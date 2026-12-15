import type { Storage } from "./types";

/**
 * Maximum pixel dimensions for PNG seals and signatures (no server-side
 * resizer in package.json, so oversize PNGs are rejected via IHDR parsing).
 */
export const MAX_BRANDED_PNG_DIMENSION = 2000;

/** Maximum total pixel count (40 MP) for uploaded photos, covers, and thumbnails. */
export const MAX_IMAGE_PIXELS = 40_000_000;

/** Maximum single-axis dimension for any raster image (guards against extreme aspect ratios). */
export const MAX_IMAGE_DIMENSION = 20_000;

const QUICKTIME_BOXES = new Set(["ftyp", "moov", "mdat", "wide", "free", "skip", "pnot"]);

/**
 * Verify that the leading bytes of `buf` match the declared `contentType`.
 * Works on both full buffers and 32-byte ranged prefixes from object storage.
 * Fails closed for any unrecognized contentType.
 */
export function matchesMagicBytes(buf: Buffer, contentType: string): boolean {
  switch (contentType) {
    case "image/png":
      return (
        buf.length >= 8 &&
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47 &&
        buf[4] === 0x0d &&
        buf[5] === 0x0a &&
        buf[6] === 0x1a &&
        buf[7] === 0x0a
      );
    case "image/jpeg":
      return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case "image/webp":
      return (
        buf.length >= 12 &&
        buf.subarray(0, 4).toString("ascii") === "RIFF" &&
        buf.subarray(8, 12).toString("ascii") === "WEBP"
      );
    case "image/gif": {
      if (buf.length < 6) return false;
      const head = buf.subarray(0, 6).toString("ascii");
      return head === "GIF87a" || head === "GIF89a";
    }
    case "application/pdf":
      return buf.length >= 5 && buf.subarray(0, 5).toString("ascii") === "%PDF-";
    case "video/mp4":
    case "audio/mp4":
      return buf.length >= 12 && buf.subarray(4, 8).toString("ascii") === "ftyp";
    case "video/quicktime":
      return buf.length >= 12 && QUICKTIME_BOXES.has(buf.subarray(4, 8).toString("ascii"));
    case "audio/mpeg": {
      if (buf.length >= 3 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
        return true; // ID3v2 tag
      }
      // Raw MPEG audio frame sync: 11 leading 1-bits, valid version (!= 01), valid layer (!= 00).
      return (
        buf.length >= 2 &&
        buf[0] === 0xff &&
        (buf[1] & 0xe0) === 0xe0 &&
        (buf[1] & 0x18) !== 0x08 &&
        (buf[1] & 0x06) !== 0x00
      );
    }
    case "audio/webm":
      return buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
    default:
      return false;
  }
}

/**
 * Parse pixel dimensions from raster image headers (PNG IHDR, JPEG SOF,
 * WebP VP8/VP8L/VP8X, GIF logical screen descriptor). Returns null if the
 * header is missing, truncated, or corrupt.
 */
export function parseImageDimensions(
  buf: Buffer,
  contentType: string,
): { width: number; height: number } | null {
  switch (contentType) {
    case "image/png": {
      if (!matchesMagicBytes(buf, "image/png") || buf.length < 24) return null;
      if (buf.subarray(12, 16).toString("ascii") !== "IHDR") return null;
      const width = buf.readUInt32BE(16);
      const height = buf.readUInt32BE(20);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    case "image/jpeg": {
      if (!matchesMagicBytes(buf, "image/jpeg")) return null;
      let i = 2;
      while (i + 1 < buf.length) {
        if (buf[i] !== 0xff) return null;
        while (i < buf.length && buf[i] === 0xff) i++;
        if (i >= buf.length) return null;
        const marker = buf[i++];
        // Standalone markers with no payload length.
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
        // EOI or Start of Scan: image dimensions must precede SOS.
        if (marker === 0xd9 || marker === 0xda) return null;
        if (i + 2 > buf.length) return null;
        const segLen = buf.readUInt16BE(i);
        if (segLen < 2 || i + segLen > buf.length) return null;
        // Start of Frame markers (excluding DHT=0xC4, JPG=0xC8, DAC=0xCC).
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          if (segLen < 7) return null;
          const height = buf.readUInt16BE(i + 3);
          const width = buf.readUInt16BE(i + 5);
          return width > 0 && height > 0 ? { width, height } : null;
        }
        i += segLen;
      }
      return null;
    }
    case "image/webp": {
      if (!matchesMagicBytes(buf, "image/webp") || buf.length < 25) return null;
      const chunk = buf.subarray(12, 16).toString("ascii");
      if (chunk === "VP8 ") {
        if (buf.length < 30) return null;
        if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null;
        const width = buf.readUInt16LE(26) & 0x3fff;
        const height = buf.readUInt16LE(28) & 0x3fff;
        return width > 0 && height > 0 ? { width, height } : null;
      }
      if (chunk === "VP8L") {
        if (buf.length < 25 || buf[20] !== 0x2f) return null;
        const bits = buf.readUInt32LE(21);
        const width = (bits & 0x3fff) + 1;
        const height = ((bits >> 14) & 0x3fff) + 1;
        return width > 0 && height > 0 ? { width, height } : null;
      }
      if (chunk === "VP8X") {
        if (buf.length < 30) return null;
        const width = (buf[24] | (buf[25] << 8) | (buf[26] << 16)) + 1;
        const height = (buf[27] | (buf[28] << 8) | (buf[29] << 16)) + 1;
        return width > 0 && height > 0 ? { width, height } : null;
      }
      return null;
    }
    case "image/gif": {
      if (!matchesMagicBytes(buf, "image/gif") || buf.length < 10) return null;
      const width = buf.readUInt16LE(6);
      const height = buf.readUInt16LE(8);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    default:
      return null;
  }
}

/**
 * Read the leading `length` bytes of a stored object using a ranged GET when
 * supported by the storage driver, falling back to reading only the prefix
 * from `get()`.
 */
export async function readStorageHead(storage: Storage, key: string, length = 32): Promise<Buffer> {
  if (storage.getRange) {
    return storage.getRange(key, 0, length - 1);
  }
  const stream = await storage.get(key);
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).subarray(0, length));
    };
    stream.on("data", (chunk: Buffer | Uint8Array | string) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      chunks.push(buf);
      total += buf.length;
      if (total >= length) {
        if ("destroy" in stream && typeof stream.destroy === "function") {
          stream.destroy();
        }
        finish();
      }
    });
    stream.on("end", finish);
    stream.on("close", finish);
    stream.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}
