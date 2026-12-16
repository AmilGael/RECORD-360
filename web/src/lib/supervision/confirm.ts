import { prisma } from "@/lib/db";
import { UserError } from "@/lib/errors/user-error";
import { storage as defaultStorage } from "@/lib/storage";
import type { Storage } from "@/lib/storage/types";
import type { SessionUser } from "@/lib/authz/projects";
import { loadCreatableProject } from "./access";
import { inspectPdfSibling, inspectViewPhoto, readObject } from "./images";
import { MAX_CONFIRM_BATCH } from "./limits";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ConfirmResult =
  | { ok: true }
  | { ok: false; clientPhotoId: string; error: UserError };

/**
 * Reads and validates up to 20 photos the phone just uploaded. Stores the
 * verified sha256, pdfSha256, bytes, width, height and verifiedAt. Final sync
 * trusts those columns and does not open the files again.
 */
export async function confirmSupervisionPhotos(
  user: SessionUser,
  input: { projectId: string; idempotencyKey: string; clientPhotoIds: string[] },
  disk: Storage = defaultStorage,
): Promise<ConfirmResult> {
  const projectId = input.projectId?.trim() ?? "";
  const idempotencyKey = input.idempotencyKey?.trim() ?? "";
  if (!UUID_RE.test(idempotencyKey)) throw new UserError("invalidRequest");
  const ids = input.clientPhotoIds ?? [];
  if (ids.length === 0 || ids.length > MAX_CONFIRM_BATCH) throw new UserError("supervisionConfirmBatch");
  await loadCreatableProject(user, projectId);

  for (const clientPhotoId of ids) {
    const row = await prisma.supervisionPhotoStaging.findUnique({
      where: { projectId_idempotencyKey_clientPhotoId: { projectId, idempotencyKey, clientPhotoId } },
    });
    if (!row || row.userId !== user.id || row.expiresAt.getTime() < Date.now()) {
      return { ok: false, clientPhotoId, error: new UserError("supervisionPhotoInvalid") };
    }
    // Already verified: keep the first verified hashes; a repeat confirm (the
    // phone lost the first response) must not re-hash whatever is there now.
    if (row.verifiedAt) continue;
    try {
      const viewBuf = await readObject(row.key, disk);
      const pdfBuf = await readObject(row.pdfKey, disk);
      const view = inspectViewPhoto(viewBuf);
      const pdf = inspectPdfSibling(pdfBuf, view);
      await prisma.supervisionPhotoStaging.update({
        where: { id: row.id },
        data: {
          sha256: view.sha256,
          pdfSha256: pdf.sha256,
          bytes: view.bytes,
          width: view.width,
          height: view.height,
          verifiedAt: new Date(),
        },
      });
    } catch (error) {
      const reason = error instanceof UserError ? error : new UserError("supervisionPhotoInvalid");
      return { ok: false, clientPhotoId, error: reason };
    }
  }
  return { ok: true };
}
