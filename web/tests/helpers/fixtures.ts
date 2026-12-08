/**
 * Minimal valid binary headers for every allowed upload MIME type so unit and
 * integration tests satisfy magic-byte and image-dimension checks without
 * committing binary blobs.
 */

export function makePngBuffer(width = 1, height = 1, extraBytes = 0): Buffer {
  // 8-byte PNG signature + 25-byte IHDR chunk (4 len + 4 type + 13 data + 4 crc)
  const buf = Buffer.alloc(Math.max(33, extraBytes));
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8; // bit depth
  buf[25] = 6; // RGBA
  return buf;
}

export function makeJpegBuffer(width = 1, height = 1, extraBytes = 0): Buffer {
  // SOI (FF D8) + SOF0 (FF C0, len=11, precision=8, height, width, 1 comp) + EOI (FF D9)
  const minLen = 2 + 2 + 11 + 2;
  const buf = Buffer.alloc(Math.max(minLen, extraBytes));
  buf[0] = 0xff;
  buf[1] = 0xd8;
  buf[2] = 0xff;
  buf[3] = 0xc0;
  buf.writeUInt16BE(11, 4);
  buf[6] = 8;
  buf.writeUInt16BE(height, 7);
  buf.writeUInt16BE(width, 9);
  buf[11] = 1;
  buf[minLen - 2] = 0xff;
  buf[minLen - 1] = 0xd9;
  return buf;
}

export function makeWebpBuffer(width = 1, height = 1, extraBytes = 0): Buffer {
  // RIFF + size + WEBP + VP8X (10-byte payload: flags + 24-bit w-1 + 24-bit h-1)
  const buf = Buffer.alloc(Math.max(30, extraBytes));
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(buf.length - 8, 4);
  buf.write("WEBP", 8, "ascii");
  buf.write("VP8X", 12, "ascii");
  buf.writeUInt32LE(10, 16);
  const wm1 = Math.max(0, width - 1);
  const hm1 = Math.max(0, height - 1);
  buf[24] = wm1 & 0xff;
  buf[25] = (wm1 >> 8) & 0xff;
  buf[26] = (wm1 >> 16) & 0xff;
  buf[27] = hm1 & 0xff;
  buf[28] = (hm1 >> 8) & 0xff;
  buf[29] = (hm1 >> 16) & 0xff;
  return buf;
}

export function makeGifBuffer(width = 1, height = 1, extraBytes = 0): Buffer {
  const buf = Buffer.alloc(Math.max(10, extraBytes));
  buf.write("GIF89a", 0, "ascii");
  buf.writeUInt16LE(width, 6);
  buf.writeUInt16LE(height, 8);
  return buf;
}

export function makePdfBuffer(extraBytes = 0): Buffer {
  const buf = Buffer.alloc(Math.max(16, extraBytes));
  buf.write("%PDF-1.4\n%%EOF\n", 0, "ascii");
  return buf;
}

export function makeMp4Buffer(brand = "isom", extraBytes = 0): Buffer {
  const buf = Buffer.alloc(Math.max(16, extraBytes));
  buf.writeUInt32BE(16, 0);
  buf.write("ftyp", 4, "ascii");
  buf.write(brand, 8, "ascii");
  return buf;
}

export function makeMp3Buffer(extraBytes = 0): Buffer {
  const buf = Buffer.alloc(Math.max(16, extraBytes));
  buf.write("ID3", 0, "ascii");
  buf[3] = 3;
  return buf;
}

export function makeWebmBuffer(extraBytes = 0): Buffer {
  const buf = Buffer.alloc(Math.max(16, extraBytes));
  buf[0] = 0x1a;
  buf[1] = 0x45;
  buf[2] = 0xdf;
  buf[3] = 0xa3;
  return buf;
}

export function makeFixtureBuffer(contentType: string, size = 0): Buffer {
  switch (contentType) {
    case "image/png":
      return makePngBuffer(10, 10, size);
    case "image/jpeg":
      return makeJpegBuffer(10, 10, size);
    case "image/webp":
      return makeWebpBuffer(10, 10, size);
    case "image/gif":
      return makeGifBuffer(10, 10, size);
    case "application/pdf":
      return makePdfBuffer(size);
    case "video/mp4":
      return makeMp4Buffer("isom", size);
    case "video/quicktime":
      return makeMp4Buffer("qt  ", size);
    case "audio/mp4":
      return makeMp4Buffer("M4A ", size);
    case "audio/mpeg":
      return makeMp3Buffer(size);
    case "audio/webm":
      return makeWebmBuffer(size);
    default:
      return Buffer.alloc(Math.max(16, size));
  }
}

export function makeFixtureFile(name: string, contentType: string, size = 0): File {
  const buf = makeFixtureBuffer(contentType, size);
  return new File([new Uint8Array(buf)], name, { type: contentType });
}
