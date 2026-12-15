import type { Storage } from "@/lib/storage/types";
import { attachmentKindForType } from "@/lib/storage/mime";
import {
  MAX_IMAGE_DIMENSION,
  MAX_IMAGE_PIXELS,
  matchesMagicBytes,
  parseImageDimensions,
} from "@/lib/storage/magic";
import type { AttachmentType } from "@prisma/client";
import { createHash } from "node:crypto";
import { UserError } from "@/lib/errors/user-error";

export type PreparedAttachment = { key: string; fileType: AttachmentType; url: string; sha256: string };

const MAX_FILES = 10;
const MAX_TOTAL_BYTES = 55 * 1024 * 1024;
// Per-type caps MUST stay below the Next server-action bodySizeLimit (next.config.ts,
// currently 60mb) so an oversize file is rejected here with a graceful message instead
// of the opaque framework body-limit error. Larger media (esp. video) needs the
// dedicated upload route / cloud storage planned in a later phase.
export const SIZE_CAP: Record<AttachmentType, number> = {
  IMAGE: 15 * 1024 * 1024,
  PDF: 30 * 1024 * 1024,
  AUDIO: 30 * 1024 * 1024,
  VIDEO: 50 * 1024 * 1024,
  SPREADSHEET: 10 * 1024 * 1024,
};

/**
 * Validate, content-hash, and store uploaded files (image / pdf / video / audio).
 * - Empty / 0-byte files are dropped first so they don't count toward limits.
 * - Every file is validated (count, total size, type, per-type cap, magic bytes,
 *   and image dimensions) BEFORE any `storage.put` is attempted.
 * - If a later `storage.put` fails, already-written keys are best-effort removed.
 */
export async function prepareAttachments(files: File[], storage: Storage): Promise<PreparedAttachment[]> {
  const nonEmpty = files.filter((file): file is File => Boolean(file) && file.size > 0);
  if (nonEmpty.length > MAX_FILES) {
    throw new UserError("fileTooMany", { max: MAX_FILES });
  }
  const totalBytes = nonEmpty.reduce((sum, file) => sum + file.size, 0);
  if (totalBytes > MAX_TOTAL_BYTES) {
    throw new UserError("fileTotalTooBig");
  }

  // Validate all files and read their buffers before writing anything to storage.
  const validated: Array<{ file: File; kind: AttachmentType; buffer: Buffer; sha256: string }> = [];
  for (const file of nonEmpty) {
    const kind = attachmentKindForType(file.type);
    if (!kind) {
      throw new UserError("fileType");
    }
    if (file.size > SIZE_CAP[kind]) {
      throw new UserError("fileTooBig");
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    if (!matchesMagicBytes(buffer, file.type)) {
      throw new UserError("fileType");
    }
    if (kind === "IMAGE") {
      const dims = parseImageDimensions(buffer, file.type);
      if (!dims) {
        throw new UserError("fileType");
      }
      if (
        dims.width > MAX_IMAGE_DIMENSION ||
        dims.height > MAX_IMAGE_DIMENSION ||
        dims.width * dims.height > MAX_IMAGE_PIXELS
      ) {
        throw new UserError("imageDimensionsTooBig", { max: "40 MP" });
      }
    }
    const sha256 = createHash("sha256").update(buffer).digest("hex");
    validated.push({ file, kind, buffer, sha256 });
  }

  const out: PreparedAttachment[] = [];
  for (const item of validated) {
    let saved: { url: string; key: string };
    try {
      saved = await storage.put({
        buffer: item.buffer,
        filename: item.file.name,
        contentType: item.file.type,
      });
    } catch {
      if (out.length > 0 && storage.remove) {
        const cleanup = await Promise.allSettled(out.map(({ key }) => storage.remove!(key)));
        for (const result of cleanup) {
          if (result.status === "rejected") console.error("[prepareAttachments cleanup]", result.reason);
        }
      }
      throw new UserError("fileSaveFailed");
    }
    out.push({ key: saved.key, fileType: item.kind, url: saved.url, sha256: item.sha256 });
  }
  return out;
}
