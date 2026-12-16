import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { PUT_TOKEN_TTL_MS } from "./limits";

export type PutPart = "view" | "pdf";

export type PutGrant = {
  key: string;
  part: PutPart;
  size: number;
  exp: number;
  token: string;
  projectId: string;
  idempotencyKey: string;
  clientPhotoId: string;
  userId: string;
};

function secret(): string {
  const value = process.env.AUTH_SECRET;
  if (!value) throw new Error("AUTH_SECRET is not set");
  return value;
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("hex");
}

export function issuePutGrant(
  userId: string,
  projectId: string,
  idempotencyKey: string,
  clientPhotoId: string,
  key: string,
  part: PutPart,
  size: number,
  now = Date.now(),
): PutGrant {
  const exp = now + PUT_TOKEN_TTL_MS;
  const token = sign(`${userId}:${projectId}:${idempotencyKey}:${clientPhotoId}:${key}:${part}:${size}:${exp}`);
  return { key, part, size, exp, token, projectId, idempotencyKey, clientPhotoId, userId };
}

export function verifyPutGrant(grant: PutGrant, now = Date.now()): boolean {
  if (!grant.projectId || !grant.userId || !grant.key) return false;
  if (grant.part !== "view" && grant.part !== "pdf") return false;
  if (!Number.isInteger(grant.size) || grant.size <= 0) return false;
  if (!Number.isFinite(grant.exp) || grant.exp < now) return false;
  const expected = Buffer.from(
    sign(`${grant.userId}:${grant.projectId}:${grant.idempotencyKey}:${grant.clientPhotoId}:${grant.key}:${grant.part}:${grant.size}:${grant.exp}`),
  );
  const got = Buffer.from(String(grant.token ?? ""));
  return expected.length === got.length && timingSafeEqual(expected, got);
}

/** App upload URL for the local driver. The phone PUTs the same way it PUTs to R2. */
export function localPutUrl(grant: PutGrant): string {
  const search = new URLSearchParams({
    userId: grant.userId,
    projectId: grant.projectId,
    idempotencyKey: grant.idempotencyKey,
    clientPhotoId: grant.clientPhotoId,
    key: grant.key,
    part: grant.part,
    size: String(grant.size),
    exp: String(grant.exp),
    token: grant.token,
  });
  return `/api/supervisiones/uploads/put?${search.toString()}`;
}
