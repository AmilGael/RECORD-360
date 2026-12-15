import { existsSync, mkdirSync } from "node:fs";
import { open, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Storage } from "./types";
import { extensionForType } from "./mime";

const ROOT = path.join(process.cwd(), ".uploads");
const MINTED_KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]+$/i;

export class LocalDiskStorage implements Storage {
  async put(file: { buffer: Buffer; filename: string; contentType: string }) {
    // Validate against the MIME allowlist and derive the extension from the
    // validated type — the user-supplied filename is never trusted.
    const ext = extensionForType(file.contentType);
    if (!ext) {
      throw new Error(`Unsupported file type: ${file.contentType}`);
    }
    if (!existsSync(ROOT)) mkdirSync(ROOT, { recursive: true });
    const key = `${randomUUID()}${ext}`;
    await writeFile(path.join(ROOT, key), file.buffer);
    return { key, url: `/api/media/${key}` };
  }

  async putAt(key: string, file: { buffer: Buffer; contentType: string }) {
    const ext = extensionForType(file.contentType);
    if (!ext) throw new Error(`Unsupported file type: ${file.contentType}`);
    const safe = path.basename(key);
    if (!MINTED_KEY_RE.test(safe) || !safe.toLowerCase().endsWith(ext)) {
      throw new Error("Refusing to write an unexpected storage key");
    }
    if (!existsSync(ROOT)) mkdirSync(ROOT, { recursive: true });
    await writeFile(path.join(ROOT, safe), file.buffer);
  }

  async remove(key: string) {
    await rm(path.join(ROOT, path.basename(key)), { force: true });
  }

  async get(key: string): Promise<NodeJS.ReadableStream> {
    const safe = path.basename(key); // prevent traversal
    // Open the file before returning a stream so a missing key rejects
    // immediately (letting /api/media return 404 instead of crashing mid-stream).
    const fh = await open(path.join(ROOT, safe), "r");
    return fh.createReadStream();
  }

  async stat(key: string): Promise<{ size: number } | null> {
    const safe = path.basename(key);
    try {
      const info = await stat(path.join(ROOT, safe));
      return { size: info.size };
    } catch {
      return null;
    }
  }

  async getRange(key: string, start: number, end: number): Promise<Buffer> {
    const safe = path.basename(key);
    const fh = await open(path.join(ROOT, safe), "r");
    try {
      const length = Math.max(0, end - start + 1);
      const buf = Buffer.alloc(length);
      const { bytesRead } = await fh.read(buf, 0, length, start);
      return buf.subarray(0, bytesRead);
    } finally {
      await fh.close();
    }
  }
}
