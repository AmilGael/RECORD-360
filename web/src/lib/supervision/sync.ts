import type { Prisma, SupervisionPriority } from "@prisma/client";
import { prisma } from "@/lib/db";
import { UserError } from "@/lib/errors/user-error";
import { storage as defaultStorage } from "@/lib/storage";
import { contentTypeForKey } from "@/lib/storage/mime";
import type { Storage } from "@/lib/storage/types";
import type { SessionUser } from "@/lib/authz/projects";
import { messageFields } from "@/lib/notifications/messages";
import { notifyEvent } from "@/lib/notifications/events";
import { authorSignature, loadCreatableProject } from "./access";
import { readObject, sha256Buffer } from "./images";
import {
  FUTURE_SKEW_MS,
  MAX_DESCRIPTION,
  MAX_OBSERVATIONS,
  MAX_PHOTOS_PER_OBSERVATION,
  MAX_PHOTOS_PER_SUPERVISION,
} from "./limits";
import { supervisionSeal, type SealObservation } from "./seal";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRIORITIES = new Set<SupervisionPriority>(["LOW", "MEDIUM", "CRITICAL"]);

export type SyncPhotoInput = { clientPhotoId: string };
export type SyncObservationInput = {
  segmentId: string | null;
  priority: SupervisionPriority;
  description: string;
  photos: SyncPhotoInput[];
};

export type SyncSuccess = { ok: true; id: string; created: boolean };
export type SyncIncomplete = { ok: false; missing: string[] };

function parseInstant(value: string, now: number): Date {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new UserError("supervisionFuture");
  if (date.getTime() > now + FUTURE_SKEW_MS) throw new UserError("supervisionFuture");
  return date;
}

export async function syncSupervision(
  user: SessionUser,
  input: {
    projectId: string;
    idempotencyKey: string;
    startedAt: string;
    clientCapturedAt: string;
    observations: SyncObservationInput[];
  },
  disk: Storage = defaultStorage,
): Promise<SyncSuccess | SyncIncomplete> {
  const projectId = input.projectId?.trim() ?? "";
  const idempotencyKey = input.idempotencyKey?.trim() ?? "";
  if (!UUID_RE.test(idempotencyKey)) throw new UserError("invalidRequest");
  const project = await loadCreatableProject(user, projectId);

  const existing = await prisma.supervision.findUnique({
    where: { projectId_idempotencyKey: { projectId, idempotencyKey } },
    select: { id: true },
  });
  if (existing) return { ok: true, id: existing.id, created: false };

  const observations = input.observations ?? [];
  if (observations.length === 0 || observations.length > MAX_OBSERVATIONS) {
    throw new UserError("supervisionTooManyObservations");
  }
  let photoCount = 0;
  const photoIds: string[] = [];
  for (const observation of observations) {
    const description = observation.description?.trim() ?? "";
    if (!description) throw new UserError("supervisionDescriptionRequired");
    if (description.length > MAX_DESCRIPTION) throw new UserError("supervisionTextTooLong");
    if (!PRIORITIES.has(observation.priority)) throw new UserError("invalidRequest");
    const photos = observation.photos ?? [];
    if (photos.length === 0 || photos.length > MAX_PHOTOS_PER_OBSERVATION) throw new UserError("supervisionTooManyPhotos");
    photoCount += photos.length;
    for (const photo of photos) photoIds.push(photo.clientPhotoId);
  }
  if (photoCount > MAX_PHOTOS_PER_SUPERVISION) throw new UserError("supervisionPhotoTotal");
  if (new Set(photoIds).size !== photoIds.length) throw new UserError("invalidRequest");

  const nowMs = Date.now();
  const startedAt = parseInstant(input.startedAt, nowMs);
  const clientCapturedAt = parseInstant(input.clientCapturedAt, nowMs);

  const staged = await prisma.supervisionPhotoStaging.findMany({
    where: { projectId, idempotencyKey, userId: user.id, clientPhotoId: { in: photoIds } },
  });
  const stagedById = new Map(staged.map((row) => [row.clientPhotoId, row]));
  const missing = photoIds.filter((id) => {
    const row = stagedById.get(id);
    return !row || !row.verifiedAt || !row.sha256 || !row.pdfSha256 || row.bytes == null;
  });
  if (missing.length > 0) return { ok: false, missing };

  const author = await authorSignature(user.id);
  if (!author.signatureKey) throw new UserError("supervisionSignatureMissing");

  const signatureBytes = await readObject(author.signatureKey, disk);
  const signatureSha256 = sha256Buffer(signatureBytes);
  const contentType = contentTypeForKey(author.signatureKey) ?? "image/png";
  const copy = await disk.put({ buffer: signatureBytes, filename: "signature", contentType });

  try {
    const id = await prisma.$transaction(async (tx) => {
      const again = await tx.supervision.findUnique({
        where: { projectId_idempotencyKey: { projectId, idempotencyKey } },
        select: { id: true },
      });
      if (again) throw new AlreadySealed(again.id);

      const freshAuthor = await tx.user.findUnique({
        where: { id: user.id },
        select: { signatureKey: true, name: true, role: true },
      });
      if (!freshAuthor?.signatureKey) throw new UserError("supervisionSignatureMissing");

      const serverCreatedAt = new Date();
      const sealedObservations: SealObservation[] = [];
      for (const observation of observations) {
        let segmentName: string | null = null;
        let segmentId: string | null = null;
        if (observation.segmentId) {
          const segment = await tx.segment.findFirst({
            where: { id: observation.segmentId, projectId },
            select: { id: true, name: true },
          });
          if (!segment) throw new UserError("invalidBlock");
          segmentId = segment.id;
          segmentName = segment.name;
        }
        sealedObservations.push({
          segmentId,
          segmentName,
          priority: observation.priority,
          description: observation.description.trim(),
          photos: observation.photos.map((photo) => {
            const row = stagedById.get(photo.clientPhotoId)!;
            return { sha256: row.sha256!, pdfSha256: row.pdfSha256! };
          }),
        });
      }

      const seal = supervisionSeal({
        projectId,
        authorId: user.id,
        authorName: freshAuthor.name,
        authorRole: freshAuthor.role,
        startedAt: startedAt.toISOString(),
        clientCapturedAt: clientCapturedAt.toISOString(),
        serverCreatedAt: serverCreatedAt.toISOString(),
        observations: sealedObservations,
        signatureSha256,
      });

      const created = await tx.supervision.create({
        data: {
          projectId,
          idempotencyKey,
          authorId: user.id,
          authorName: freshAuthor.name,
          authorRole: freshAuthor.role,
          startedAt,
          clientCapturedAt,
          serverCreatedAt,
          signatureKey: copy.key,
          signatureSha256,
          seal,
          observations: {
            create: sealedObservations.map((observation, index) => ({
              position: index,
              segmentId: observation.segmentId,
              segmentName: observation.segmentName,
              priority: observation.priority,
              description: observation.description,
              photos: {
                create: observations[index].photos.map((photo, position) => {
                  const row = stagedById.get(photo.clientPhotoId)!;
                  return {
                    position,
                    key: row.key,
                    pdfKey: row.pdfKey,
                    url: `/api/media/${row.key}`,
                    sha256: row.sha256!,
                    pdfSha256: row.pdfSha256!,
                    bytes: row.bytes!,
                  };
                }),
              },
            })),
          },
        },
        select: { id: true },
      });

      await tx.supervisionPhotoStaging.deleteMany({ where: { projectId, idempotencyKey } });

      const critical = sealedObservations.filter((observation) => observation.priority === "CRITICAL").length;
      const fields = messageFields("supervision.created", { project: project.name, critical: String(critical) });
      await notifyEvent(
        {
          key: "supervision.created",
          companyId: project.companyId,
          actorId: user.id,
          projectId: project.id,
          title: fields.title,
          body: fields.body,
          messageKey: fields.messageKey,
          messageParams: fields.messageParams as Prisma.InputJsonValue,
          link: `/app/projects/${project.id}/supervisiones/${created.id}`,
        },
        tx,
      );
      return created.id;
    }, { timeout: 30_000, maxWait: 10_000 });
    return { ok: true, id, created: true };
  } catch (error) {
    await disk.remove?.(copy.key);
    if (error instanceof AlreadySealed) return { ok: true, id: error.supervisionId, created: false };
    throw error;
  }
}

class AlreadySealed extends Error {
  constructor(readonly supervisionId: string) {
    super("already-sealed");
  }
}
