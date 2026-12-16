import { createHash } from "node:crypto";
import { UserError } from "@/lib/errors/user-error";
import { storage } from "@/lib/storage";
import {
  MAX_IMAGE_DIMENSION,
  MAX_IMAGE_PIXELS,
  matchesMagicBytes,
  parseImageDimensions,
} from "@/lib/storage/magic";
import type { Storage } from "@/lib/storage/types";
import { PDF_ASPECT_TOLERANCE, PDF_MAX_BYTES, PDF_MAX_EDGE, VIEW_MAX_BYTES } from "./limits";

export type ImageFacts = { sha256: string; bytes: number; width: number; height: number };

export async function readObject(key: string, disk: Storage = storage): Promise<Buffer> {
  const stream = await disk.get(key);
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export function sha256Buffer(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

function asJpeg(buf: Buffer, maxBytes: number): ImageFacts {
  if (buf.length === 0 || buf.length > maxBytes) throw new UserError("supervisionPhotoInvalid");
  if (!matchesMagicBytes(buf, "image/jpeg")) throw new UserError("supervisionPhotoInvalid");
  const dims = parseImageDimensions(buf, "image/jpeg");
  if (!dims) throw new UserError("supervisionPhotoInvalid");
  if (
    dims.width > MAX_IMAGE_DIMENSION ||
    dims.height > MAX_IMAGE_DIMENSION ||
    dims.width * dims.height > MAX_IMAGE_PIXELS
  ) {
    throw new UserError("supervisionPhotoInvalid");
  }
  return { sha256: sha256Buffer(buf), bytes: buf.length, width: dims.width, height: dims.height };
}

export function inspectViewPhoto(buf: Buffer): ImageFacts {
  return asJpeg(buf, VIEW_MAX_BYTES);
}

/**
 * The PDF sibling is a JPEG of the same picture, small enough to embed.
 * Longest edge <= 320, size <= 16 KB, aspect within 2% of the view photo.
 */
export function inspectPdfSibling(buf: Buffer, view: { width: number; height: number }): ImageFacts {
  if (buf.length > PDF_MAX_BYTES) throw new UserError("supervisionPdfSibling");
  const facts = asJpeg(buf, PDF_MAX_BYTES);
  const edge = Math.max(facts.width, facts.height);
  if (edge > PDF_MAX_EDGE) throw new UserError("supervisionPdfSibling");
  const viewRatio = view.width / view.height;
  const pdfRatio = facts.width / facts.height;
  if (!Number.isFinite(viewRatio) || !Number.isFinite(pdfRatio)) throw new UserError("supervisionPdfSibling");
  if (Math.abs(viewRatio - pdfRatio) / viewRatio > PDF_ASPECT_TOLERANCE) {
    throw new UserError("supervisionPdfSibling");
  }
  return facts;
}
