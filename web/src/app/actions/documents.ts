"use server";
import { prisma } from "@/lib/db";
import { revalidatePath } from "next/cache";
import type { DocumentKind } from "@prisma/client";
import { prepareAttachments } from "@/lib/registro/upload";
import { storage } from "@/lib/storage";
import { canAccessProject, projectAccessWhere, requireProjectStructureAccess } from "@/lib/authz/projects";
import { requireFreshSession } from "@/lib/auth/session";
import { GENERATED_KEY_RE, verifyImageThumbGrant, verifyUploadGrant } from "@/lib/uploads/grant";
import type { AttachmentType } from "@prisma/client";
import { attachmentKindForType, contentTypeForKey } from "@/lib/storage/mime";
import {
  MAX_IMAGE_DIMENSION,
  MAX_IMAGE_PIXELS,
  matchesMagicBytes,
  parseImageDimensions,
  readStorageHead,
} from "@/lib/storage/magic";
import { sanitizeFileName } from "@/lib/storage/filename";
import { userText } from "@/lib/errors/form-result";
import { toUserMessage } from "@/lib/errors/user-error";
import { getDict } from "@/i18n/server";

export type DocResult = { ok: true } | { ok: false; error: string };

const DOCUMENT_KINDS: DocumentKind[] = ["PLANO", "DOCUMENTO", "LEVANTAMIENTO", "IDEA", "MINUTA", "PLANO_ACTUALIZADO"];
const ATTACHMENT_TYPES: AttachmentType[] = ["IMAGE", "PDF", "VIDEO", "AUDIO"];
const THUMB_MAX_BYTES = 2 * 1024 * 1024;
const THUMB_HEADER_BYTES = 64 * 1024;
const IMAGE_HEADER_BYTES = 64 * 1024;
const IMAGE_HEADER_RETRY_BYTES = 1024 * 1024;

function parseDocumentKind(raw: unknown): DocumentKind {
  const v = String(raw ?? "PLANO");
  return DOCUMENT_KINDS.includes(v as DocumentKind) ? (v as DocumentKind) : "PLANO";
}

async function storeFallbackThumb(raw: FormDataEntryValue | null): Promise<string | null> {
  if (!(raw instanceof File) || raw.size === 0 || raw.size > THUMB_MAX_BYTES) return null;
  const kind = attachmentKindForType(raw.type);
  if (kind !== "IMAGE") return null;
  try {
    const buffer = Buffer.from(await raw.arrayBuffer());
    if (!matchesMagicBytes(buffer, raw.type)) return null;
    const dims = parseImageDimensions(buffer, raw.type);
    if (
      !dims ||
      dims.width > MAX_IMAGE_DIMENSION ||
      dims.height > MAX_IMAGE_DIMENSION ||
      dims.width * dims.height > MAX_IMAGE_PIXELS
    ) {
      return null;
    }
    const saved = await storage.put({ buffer, filename: raw.name, contentType: raw.type });
    return saved.key;
  } catch {
    return null;
  }
}

type StoredCheckResult = { ok: true } | { ok: false; errorKey: "fileType" | "imageDimensionsTooBig" };

/**
 * Verify a direct-to-storage upload before it is recorded: leading bytes must
 * match the declared type, and IMAGE objects must also pass the same pixel
 * limits as the server-action path (prepareAttachments). Images whose
 * dimensions cannot be parsed from the head are rejected.
 */
async function verifyStoredUpload(key: string, expectedType: string): Promise<StoredCheckResult> {
  try {
    if (attachmentKindForType(expectedType) !== "IMAGE") {
      const head = await readStorageHead(storage, key, 32);
      return matchesMagicBytes(head, expectedType) ? { ok: true } : { ok: false, errorKey: "fileType" };
    }
    const meta = typeof storage.stat === "function" ? await storage.stat(key) : null;
    const size = meta?.size ?? null;
    const headLen = size != null ? Math.min(size, IMAGE_HEADER_BYTES) : IMAGE_HEADER_BYTES;
    if (headLen <= 0) return { ok: false, errorKey: "fileType" };
    const head = await readStorageHead(storage, key, headLen);
    if (!matchesMagicBytes(head, expectedType)) return { ok: false, errorKey: "fileType" };
    let dims = parseImageDimensions(head, expectedType);
    // JPEGs with large EXIF/ICC segments may place SOF past the first 64 KB:
    // one bounded retry, never a full read of a large photo.
    if (!dims && expectedType === "image/jpeg" && (size == null || size > IMAGE_HEADER_BYTES)) {
      const retryLen = size != null ? Math.min(size, IMAGE_HEADER_RETRY_BYTES) : IMAGE_HEADER_RETRY_BYTES;
      dims = parseImageDimensions(await readStorageHead(storage, key, retryLen), expectedType);
    }
    if (!dims) return { ok: false, errorKey: "fileType" };
    if (
      dims.width > MAX_IMAGE_DIMENSION ||
      dims.height > MAX_IMAGE_DIMENSION ||
      dims.width * dims.height > MAX_IMAGE_PIXELS
    ) {
      return { ok: false, errorKey: "imageDimensionsTooBig" };
    }
    return { ok: true };
  } catch {
    return { ok: false, errorKey: "fileType" };
  }
}

/**
 * True when a storage key is already recorded on a Document (as its file or
 * its miniature). Upload grants are replayable until they expire, so a key is
 * only ever registered once, and a replay must never reach the cleanup paths
 * that would delete an object another row already references.
 */
async function isKeyRegistered(key: string): Promise<boolean> {
  const existing = await prisma.document.findFirst({
    where: { OR: [{ url: `/api/media/${key}` }, { thumbKey: key }] },
    select: { id: true },
  });
  return existing != null;
}

/** `imageDimensionsTooBig` interpolates the limit; other keys take no params. */
function dimensionParams(errorKey: string): Record<string, string> | undefined {
  return errorKey === "imageDimensionsTooBig" ? { max: "40 MP" } : undefined;
}

type ThumbCheckResult =
  | { ok: true }
  | { ok: false; errorKey: "fileType" | "fileTooBig" | "imageDimensionsTooBig" };

/**
 * Validate a direct-to-storage thumbnail with the same byte-size and
 * pixel-dimension limits enforced by `storeFallbackThumb`.
 */
async function verifyStoredThumbnail(key: string, expectedType: string): Promise<ThumbCheckResult> {
  if (attachmentKindForType(expectedType) !== "IMAGE") return { ok: false, errorKey: "fileType" };
  try {
    let head: Buffer;
    let totalSize: number | null = null;
    if (typeof storage.stat === "function") {
      const meta = await storage.stat(key);
      if (!meta || meta.size <= 0) return { ok: false, errorKey: "fileType" };
      if (meta.size > THUMB_MAX_BYTES) return { ok: false, errorKey: "fileTooBig" };
      totalSize = meta.size;
      head = await readStorageHead(storage, key, Math.min(meta.size, THUMB_HEADER_BYTES));
    } else {
      head = await readStorageHead(storage, key, THUMB_MAX_BYTES + 1);
      if (head.length === 0) return { ok: false, errorKey: "fileType" };
      if (head.length > THUMB_MAX_BYTES) return { ok: false, errorKey: "fileTooBig" };
    }

    if (!matchesMagicBytes(head, expectedType)) return { ok: false, errorKey: "fileType" };

    let dims = parseImageDimensions(head, expectedType);
    // JPEGs with large EXIF/ICC profiles may place the SOF marker past 64 KB.
    if (!dims && expectedType === "image/jpeg" && totalSize != null && totalSize > THUMB_HEADER_BYTES) {
      const full = await readStorageHead(storage, key, totalSize);
      dims = parseImageDimensions(full, expectedType);
    }
    if (!dims) return { ok: false, errorKey: "fileType" };
    if (
      dims.width > MAX_IMAGE_DIMENSION ||
      dims.height > MAX_IMAGE_DIMENSION ||
      dims.width * dims.height > MAX_IMAGE_PIXELS
    ) {
      return { ok: false, errorKey: "imageDimensionsTooBig" };
    }
    return { ok: true };
  } catch {
    return { ok: false, errorKey: "fileType" };
  }
}

function readThumbGrant(formData: FormData): { key: string; fileType: string; exp: number; token: string } | null {
  const key = String(formData.get("thumbKey") ?? "").trim();
  const fileType = String(formData.get("thumbFileType") ?? "").trim();
  const token = String(formData.get("thumbToken") ?? "").trim();
  const expRaw = formData.get("thumbExp");
  if (!key && !fileType && !token && (expRaw == null || String(expRaw) === "")) return null;
  return { key, fileType, exp: Number(expRaw), token };
}

export async function createDocument(_prev: DocResult | null, formData: FormData): Promise<DocResult> {
  try {
    const user = await requireFreshSession();

    const projectId = String(formData.get("projectId"));
    if (!(await canAccessProject({ id: user.id, companyId: user.companyId, role: user.role }, projectId))) return { ok: false, error: await userText("unauthorized") };
    const segmentRaw = formData.get("segmentId");
    const segmentId = typeof segmentRaw === "string" && segmentRaw.trim() ? segmentRaw.trim() : null;
    if (segmentId) {
      const segment = await prisma.segment.findFirst({ where: { id: segmentId, projectId }, select: { id: true } });
      if (!segment) return { ok: false, error: await userText("invalidBlock") };
    }

    const title = (String(formData.get("title") ?? "").trim()) || null;
    if (title && title.length > 200) return { ok: false, error: await userText("titleTooLong") };
    const kind = parseDocumentKind(formData.get("kind"));
    const files = formData.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
    const prepared = await prepareAttachments(files, storage);
    if (prepared.length === 0) return { ok: false, error: await userText("fileRequired") };

    const thumbKey = prepared.length === 1 ? await storeFallbackThumb(formData.get("thumb")) : null;

    await prisma.document.createMany({
      data: prepared.map((a, i) => ({
        projectId, segmentId, kind, title,
        fileName: sanitizeFileName(files[i]?.name ?? ""),
        url: a.url, sha256: a.sha256, fileType: a.fileType,
        thumbKey,
        uploadedById: user.id!,
      })),
    });
    revalidatePath(`/app/projects/${projectId}`);
    revalidatePath("/app");
    return { ok: true };
  } catch (e) {
    const { t } = await getDict();
    return { ok: false, error: toUserMessage(e, t, "createDocument") };
  }
}

/**
 * Finalize a direct-to-storage upload (see /api/uploads/presign): the file is
 * already in the bucket; this only records the Document row. The HMAC grant
 * proves the key was presigned for THIS user, so a client can't register (and
 * thereby gain /api/media access to) an object it didn't upload. The sha256 is
 * client-computed and informational — documents don't join the registro
 * integrity chain. thumbKey is presentation only and never replaces url/sha256.
 */
export async function registerDocument(_prev: DocResult | null, formData: FormData): Promise<DocResult> {
  try {
    const user = await requireFreshSession();

    const projectId = String(formData.get("projectId"));
    if (!(await canAccessProject({ id: user.id, companyId: user.companyId, role: user.role }, projectId))) return { ok: false, error: await userText("unauthorized") };
    const segmentRaw = formData.get("segmentId");
    const segmentId = typeof segmentRaw === "string" && segmentRaw.trim() ? segmentRaw.trim() : null;
    if (segmentId) {
      const segment = await prisma.segment.findFirst({ where: { id: segmentId, projectId }, select: { id: true } });
      if (!segment) return { ok: false, error: await userText("invalidBlock") };
    }

    const title = (String(formData.get("title") ?? "").trim()) || null;
    if (title && title.length > 200) return { ok: false, error: await userText("titleTooLong") };
    const kind = parseDocumentKind(formData.get("kind"));
    const key = String(formData.get("key") ?? "");
    const fileTypeRaw = String(formData.get("fileType") ?? "");
    const exp = Number(formData.get("exp"));
    const token = String(formData.get("token") ?? "");
    const sha256 = String(formData.get("sha256") ?? "").toLowerCase();
    const fileName = sanitizeFileName(String(formData.get("fileName") ?? ""));

    const fileType = ATTACHMENT_TYPES.includes(fileTypeRaw as AttachmentType) ? (fileTypeRaw as AttachmentType) : null;
    if (!fileType || !GENERATED_KEY_RE.test(key) || !/^[0-9a-f]{64}$/.test(sha256)) return { ok: false, error: await userText("invalidRequest") };
    // The stored extension must map back to an allowed type — media serving
    // derives Content-Type from it.
    const expectedType = contentTypeForKey(key);
    if (!expectedType) return { ok: false, error: await userText("invalidRequest") };
    if (!verifyUploadGrant(user.id, projectId, { key, fileType, exp, token })) return { ok: false, error: await userText("unauthorized") };
    // A replayed grant must not create a second row for the same object (and
    // must not reach the cleanup below, which would delete the original's file).
    if (await isKeyRegistered(key)) return { ok: false, error: await userText("invalidRequest") };

    // Verify the uploaded object's leading bytes match its declared type (and,
    // for images, its pixel dimensions) before recording it in the database.
    const stored = await verifyStoredUpload(key, expectedType);
    if (!stored.ok) {
      await storage.remove(key).catch(() => {});
      return { ok: false, error: await userText(stored.errorKey, dimensionParams(stored.errorKey)) };
    }

    // A miniature that fails its grant, size, magic-byte, or dimension check
    // is deleted and dropped — never the main file, which is already verified
    // in the bucket. An unverified key is never recorded, so /api/media never
    // serves it.
    const thumb = readThumbGrant(formData);
    let thumbKey: string | null = null;
    // thumb.key === key would let the miniature cleanup delete the main file.
    if (thumb && thumb.key !== key && verifyImageThumbGrant(user.id, projectId, thumb) && !(await isKeyRegistered(thumb.key))) {
      const thumbType = contentTypeForKey(thumb.key);
      const check = thumbType ? await verifyStoredThumbnail(thumb.key, thumbType) : { ok: false as const, errorKey: "fileType" as const };
      if (check.ok) {
        thumbKey = thumb.key;
      } else {
        await storage.remove(thumb.key).catch(() => {});
      }
    }

    await prisma.document.create({
      data: { projectId, segmentId, kind, title, fileName, url: `/api/media/${key}`, sha256, fileType, thumbKey, uploadedById: user.id! },
    });
    revalidatePath(`/app/projects/${projectId}`);
    revalidatePath("/app");
    return { ok: true };
  } catch (e) {
    const { t } = await getDict();
    return { ok: false, error: toUserMessage(e, t, "registerDocument") };
  }
}

/**
 * Attach a miniature to a Document that does not yet have one. Atomic: an
 * existing thumbKey is never overwritten. Presentation only — url/sha256 stay.
 * Does not revalidate: the backfill loop would remount and abort on each write.
 */
export async function setDocumentThumbnail(_prev: DocResult | null, formData: FormData): Promise<DocResult> {
  try {
    const user = await requireFreshSession();
    const sessionUser = { id: user.id, companyId: user.companyId, role: user.role };
    const documentId = String(formData.get("documentId") ?? "");
    const doc = await prisma.document.findFirst({
      where: { id: documentId, project: projectAccessWhere(sessionUser) },
      select: { id: true, projectId: true },
    });
    if (!doc) return { ok: false, error: await userText("unauthorized") };
    await requireProjectStructureAccess(sessionUser, doc.projectId);

    const grant = readThumbGrant(formData);
    let thumbKey: string | null = null;
    if (grant) {
      if (!verifyImageThumbGrant(user.id, doc.projectId, grant)) return { ok: false, error: await userText("unauthorized") };
      if (await isKeyRegistered(grant.key)) return { ok: false, error: await userText("invalidRequest") };
      const thumbType = contentTypeForKey(grant.key);
      const check = thumbType ? await verifyStoredThumbnail(grant.key, thumbType) : { ok: false as const, errorKey: "fileType" as const };
      if (!check.ok) {
        await storage.remove(grant.key).catch(() => {});
        return { ok: false, error: await userText(check.errorKey, dimensionParams(check.errorKey)) };
      }
      thumbKey = grant.key;
    } else {
      thumbKey = await storeFallbackThumb(formData.get("thumb"));
    }
    if (!thumbKey) return { ok: false, error: await userText("invalidRequest") };

    const updated = await prisma.document.updateMany({
      where: { id: doc.id, thumbKey: null },
      data: { thumbKey },
    });
    // Lost the race for this document: drop our miniature, unless a concurrent
    // request has since recorded the same key on another row.
    if (updated.count === 0 && !(await isKeyRegistered(thumbKey))) {
      await storage.remove(thumbKey).catch(() => {});
    }
    return { ok: true };
  } catch (e) {
    const { t } = await getDict();
    return { ok: false, error: toUserMessage(e, t, "setDocumentThumbnail") };
  }
}
