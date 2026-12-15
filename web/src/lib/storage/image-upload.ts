import type { Storage } from "./types";
import { UserError } from "@/lib/errors/user-error";
import {
  MAX_BRANDED_PNG_DIMENSION,
  MAX_IMAGE_DIMENSION,
  MAX_IMAGE_PIXELS,
  matchesMagicBytes,
  parseImageDimensions,
} from "./magic";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const PNG_ONLY = ["image/png"];
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/**
 * Upload a branded image (project cover, user photo, firma, company seal) and
 * return its storage key. Firma and seal are PNG-only (transparent/white
 * background contract from the architect); covers and photos allow jpeg/png/webp.
 * SVG stays excluded everywhere (stored-XSS vector).
 *
 * Validates magic bytes and pixel dimensions before storing:
 * - pngOnly (seal / firma): <= 2000×2000 px PNG (checked via IHDR)
 * - general images (cover / photo): <= 40 MP
 */
export async function uploadBrandedImage(
  file: File,
  storage: Storage,
  opts: { pngOnly?: boolean } = {},
): Promise<string> {
  const allowed = opts.pngOnly ? PNG_ONLY : IMAGE_TYPES;
  if (!allowed.includes(file.type)) {
    throw new UserError(opts.pngOnly ? "imagePng" : "imageType");
  }
  if (file.size > MAX_IMAGE_BYTES) throw new UserError("imageTooBig");
  const buffer = Buffer.from(await file.arrayBuffer());
  if (!matchesMagicBytes(buffer, file.type)) {
    throw new UserError(opts.pngOnly ? "imagePng" : "imageType");
  }
  const dims = parseImageDimensions(buffer, file.type);
  if (!dims) {
    throw new UserError(opts.pngOnly ? "imagePng" : "imageType");
  }
  if (opts.pngOnly) {
    if (dims.width > MAX_BRANDED_PNG_DIMENSION || dims.height > MAX_BRANDED_PNG_DIMENSION) {
      throw new UserError("imageDimensionsTooBig", {
        max: `${MAX_BRANDED_PNG_DIMENSION}×${MAX_BRANDED_PNG_DIMENSION} px`,
      });
    }
  } else if (
    dims.width > MAX_IMAGE_DIMENSION ||
    dims.height > MAX_IMAGE_DIMENSION ||
    dims.width * dims.height > MAX_IMAGE_PIXELS
  ) {
    throw new UserError("imageDimensionsTooBig", { max: "40 MP" });
  }
  const { key } = await storage.put({ buffer, filename: file.name, contentType: file.type });
  return key;
}
