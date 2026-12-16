import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import { UserError } from "@/lib/errors/user-error";
import { storage as defaultStorage } from "@/lib/storage";
import type { Storage } from "@/lib/storage/types";
import type { SessionUser } from "@/lib/authz/projects";
import { authorSignature, loadCreatableProject } from "./access";
import {
  MAX_OPEN_SUPERVISIONS,
  MAX_PHOTOS_PER_SUPERVISION,
  MAX_STAGED_PHOTOS_PER_DAY,
  PDF_MAX_BYTES,
  STAGING_TTL_MS,
  VIEW_MAX_BYTES,
} from "./limits";
import { issuePutGrant, localPutUrl, type PutGrant } from "./put-grant";

const PHOTO_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type GrantPhotoInput = { clientPhotoId: string; size: number; pdfSize: number };

export type GrantTarget = { url: string; key: string };

export type GrantedPhoto = {
  clientPhotoId: string;
  view: GrantTarget;
  pdf: GrantTarget;
  verified: boolean;
};

async function targetFor(
  disk: Storage,
  userId: string,
  projectId: string,
  idempotencyKey: string,
  clientPhotoId: string,
  existingKey: string | null,
  part: "view" | "pdf",
  size: number,
): Promise<{ key: string; url: string }> {
  if (typeof disk.presignPut === "function") {
    if (existingKey && typeof disk.presignPutAt === "function") {
      const signed = await disk.presignPutAt(existingKey, { contentType: "image/jpeg", size });
      return { key: existingKey, url: signed.url };
    }
    if (!existingKey) {
      const signed = await disk.presignPut({ contentType: "image/jpeg", size });
      return { key: signed.key, url: signed.url };
    }
  }
  const key = existingKey ?? `${randomUUID()}.jpg`;
  const grant: PutGrant = issuePutGrant(userId, projectId, idempotencyKey, clientPhotoId, key, part, size);
  return { key, url: localPutUrl(grant) };
}

export async function issueSupervisionGrant(
  user: SessionUser,
  input: { projectId: string; idempotencyKey: string; photos: GrantPhotoInput[] },
  disk: Storage = defaultStorage,
): Promise<{ photos: GrantedPhoto[] }> {
  const projectId = input.projectId?.trim() ?? "";
  const idempotencyKey = input.idempotencyKey?.trim() ?? "";
  if (!UUID_RE.test(idempotencyKey)) throw new UserError("invalidRequest");
  const photos = input.photos ?? [];
  if (photos.length === 0 || photos.length > MAX_PHOTOS_PER_SUPERVISION) throw new UserError("supervisionPhotoTotal");
  const seen = new Set<string>();
  for (const photo of photos) {
    if (!PHOTO_ID_RE.test(photo.clientPhotoId) || seen.has(photo.clientPhotoId)) throw new UserError("invalidRequest");
    seen.add(photo.clientPhotoId);
    if (!Number.isInteger(photo.size) || photo.size <= 0 || photo.size > VIEW_MAX_BYTES) throw new UserError("supervisionPhotoInvalid");
    if (!Number.isInteger(photo.pdfSize) || photo.pdfSize <= 0 || photo.pdfSize > PDF_MAX_BYTES) throw new UserError("supervisionPdfSibling");
  }

  await loadCreatableProject(user, projectId);
  const alreadySealed = await prisma.supervision.findUnique({
    where: { projectId_idempotencyKey: { projectId, idempotencyKey } },
    select: { id: true },
  });
  if (alreadySealed) return { photos: [] };

  const author = await authorSignature(user.id);
  if (!author.signatureKey) throw new UserError("supervisionSignatureMissing");

  const now = new Date();
  const dayAgo = new Date(now.getTime() - STAGING_TTL_MS);
  const groups = await prisma.supervisionPhotoStaging.groupBy({
    by: ["projectId", "idempotencyKey"],
    where: { userId: user.id, expiresAt: { gt: now } },
  });
  let otherOpen = 0;
  let currentIsOpen = false;
  for (const group of groups) {
    const sealed = await prisma.supervision.findUnique({
      where: { projectId_idempotencyKey: { projectId: group.projectId, idempotencyKey: group.idempotencyKey } },
      select: { id: true },
    });
    if (sealed) continue;
    if (group.projectId === projectId && group.idempotencyKey === idempotencyKey) currentIsOpen = true;
    else otherOpen += 1;
  }
  if (!currentIsOpen && otherOpen >= MAX_OPEN_SUPERVISIONS) throw new UserError("supervisionTooManyOpen");

  const existing = await prisma.supervisionPhotoStaging.findMany({
    where: { projectId, idempotencyKey, clientPhotoId: { in: [...seen] } },
  });
  const existingById = new Map(existing.map((row) => [row.clientPhotoId, row]));
  const freshCount = photos.filter((photo) => !existingById.has(photo.clientPhotoId)).length;
  const recent = await prisma.supervisionPhotoStaging.count({
    where: { userId: user.id, createdAt: { gte: dayAgo } },
  });
  if (recent + freshCount > MAX_STAGED_PHOTOS_PER_DAY) throw new UserError("supervisionTooManyStaged");

  const expiresAt = new Date(now.getTime() + STAGING_TTL_MS);
  for (const photo of photos) {
    const row = existingById.get(photo.clientPhotoId);
    if (row && row.userId !== user.id) throw new UserError("unauthorized");
  }

  const granted: GrantedPhoto[] = [];
  for (const photo of photos) {
    const row = existingById.get(photo.clientPhotoId);
    // A verified row gets no new PUT URL, so its bytes can't be replaced after
    // confirm. It is reported as verified so a phone that lost the confirm
    // response skips the upload instead of failing forever.
    if (row?.verifiedAt) {
      await prisma.supervisionPhotoStaging.update({ where: { id: row.id }, data: { expiresAt } });
      granted.push({
        clientPhotoId: photo.clientPhotoId,
        view: { url: "", key: row.key },
        pdf: { url: "", key: row.pdfKey },
        verified: true,
      });
      continue;
    }
    const view = await targetFor(disk, user.id, projectId, idempotencyKey, photo.clientPhotoId, row?.key ?? null, "view", photo.size);
    const pdf = await targetFor(disk, user.id, projectId, idempotencyKey, photo.clientPhotoId, row?.pdfKey ?? null, "pdf", photo.pdfSize);
    if (row) {
      await prisma.supervisionPhotoStaging.update({
        where: { id: row.id },
        data: { expiresAt },
      });
    } else {
      await prisma.supervisionPhotoStaging.create({
        data: {
          projectId,
          userId: user.id,
          idempotencyKey,
          clientPhotoId: photo.clientPhotoId,
          key: view.key,
          pdfKey: pdf.key,
          expiresAt,
        },
      });
    }
    granted.push({
      clientPhotoId: photo.clientPhotoId,
      view: { url: view.url, key: view.key },
      pdf: { url: pdf.url, key: pdf.key },
      verified: false,
    });
  }
  return { photos: granted };
}
