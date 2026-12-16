import "server-only";
import { S3Client, DeleteObjectCommand, HeadObjectCommand, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { Readable } from "node:stream";
import { randomUUID } from "node:crypto";
import type { Storage } from "./types";
import { extensionForType } from "./mime";

const MINTED_KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]+$/i;
const PRESIGN_PUT_TTL_SECONDS = 5 * 60;

function validateMintedKey(key: string, ext: string): string {
  if (!MINTED_KEY_RE.test(key) || !key.toLowerCase().endsWith(ext)) {
    throw new Error("Refusing to write an unexpected storage key");
  }
  return key;
}

export interface S3Config {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
}

/** Read S3/R2 config from env, throwing if any required value is missing. */
export function s3ConfigFromEnv(env: Record<string, string | undefined>): S3Config {
  const endpoint = env.S3_ENDPOINT;
  const bucket = env.S3_BUCKET;
  const accessKeyId = env.S3_ACCESS_KEY_ID;
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY;
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error(
      "S3 storage is enabled (S3_BUCKET set) but S3_ENDPOINT, S3_ACCESS_KEY_ID, or S3_SECRET_ACCESS_KEY is missing.",
    );
  }
  // R2 ignores region but the SDK requires one; "auto" is the R2 convention.
  return { endpoint, bucket, accessKeyId, secretAccessKey, region: env.S3_REGION || "auto" };
}

/**
 * S3-compatible object storage (works with Cloudflare R2, AWS S3, Backblaze B2…).
 * Objects are kept PRIVATE — they are never served directly from the bucket.
 * Reads flow through the authenticated /api/media/[key] route, which calls get().
 */
export class S3Storage implements Storage {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: S3Config) {
    this.bucket = config.bucket;
    this.client = new S3Client({
      region: config.region,
      endpoint: config.endpoint,
      // Path-style avoids per-bucket subdomain DNS, which R2 endpoints don't serve.
      forcePathStyle: true,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    });
  }

  async put(file: { buffer: Buffer; filename: string; contentType: string }) {
    // Validate against the MIME allowlist and derive the extension from the
    // validated type — the user-supplied filename is never trusted. (Same
    // contract as LocalDiskStorage.)
    const ext = extensionForType(file.contentType);
    if (!ext) throw new Error(`Unsupported file type: ${file.contentType}`);
    const key = `${randomUUID()}${ext}`;
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: file.buffer,
        ContentType: file.contentType,
      }),
    );
    return { key, url: `/api/media/${key}` };
  }

  /** Presigned browser PUT (5 min). Content-Type and Content-Length are part
   *  of the signature, so the client can only upload the exact file it declared
   *  at presign time. Requires a CORS rule on the bucket allowing PUT from the
   *  app origin (see docs/deploy notes) — without it the browser preflight fails
   *  and the client falls back to the (size-limited) server-action path. */
  async presignPut(opts: { contentType: string; size: number }) {
    const ext = extensionForType(opts.contentType);
    if (!ext) throw new Error(`Unsupported file type: ${opts.contentType}`);
    const key = `${randomUUID()}${ext}`;
    const url = await getSignedUrl(
      this.client,
      new PutObjectCommand({ Bucket: this.bucket, Key: key, ContentType: opts.contentType, ContentLength: opts.size }),
      { expiresIn: PRESIGN_PUT_TTL_SECONDS, signableHeaders: new Set(["content-type", "content-length"]) },
    );
    return { url, key };
  }

  async presignPutAt(key: string, opts: { contentType: string; size: number }) {
    const ext = extensionForType(opts.contentType);
    if (!ext) throw new Error(`Unsupported file type: ${opts.contentType}`);
    const safe = validateMintedKey(key, ext);
    const url = await getSignedUrl(
      this.client,
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: safe,
        ContentType: opts.contentType,
        ContentLength: opts.size,
      }),
      { expiresIn: PRESIGN_PUT_TTL_SECONDS, signableHeaders: new Set(["content-type", "content-length"]) },
    );
    return { url, key: safe };
  }

  async putAt(key: string, file: { buffer: Buffer; contentType: string }) {
    const ext = extensionForType(file.contentType);
    if (!ext) throw new Error(`Unsupported file type: ${file.contentType}`);
    const safe = validateMintedKey(key, ext);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: safe,
        Body: file.buffer,
        ContentType: file.contentType,
      }),
    );
  }

  async remove(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async get(key: string): Promise<NodeJS.ReadableStream> {
    const safe = key.split("/").pop() ?? key; // defence-in-depth; route already sanitizes
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: safe }));
    if (!res.Body) throw new Error(`Object not found: ${safe}`);
    // In the Node runtime the S3 SDK returns the body as a Readable stream.
    return res.Body as Readable;
  }

  async stat(key: string): Promise<{ size: number } | null> {
    const safe = key.split("/").pop() ?? key;
    try {
      const res = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: safe }));
      return typeof res.ContentLength === "number" ? { size: res.ContentLength } : null;
    } catch {
      return null;
    }
  }

  async getRange(key: string, start: number, end: number): Promise<Buffer> {
    const safe = key.split("/").pop() ?? key;
    const res = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: safe, Range: `bytes=${start}-${end}` }),
    );
    if (!res.Body) throw new Error(`Object not found: ${safe}`);
    const chunks: Buffer[] = [];
    for await (const chunk of res.Body as Readable) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }
}
