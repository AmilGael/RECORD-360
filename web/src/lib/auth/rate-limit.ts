import { prisma } from "@/lib/db";

/**
 * Atomic fixed-window counter backed by LoginAttempt.
 * Returns true when this call pushes the counter ABOVE `max` within `windowMs`.
 */
export async function rateLimit(key: string, max: number, windowMs: number, now = new Date()): Promise<boolean> {
  const windowCutoff = new Date(now.getTime() - windowMs);
  const [row] = await prisma.$queryRaw<Array<{ failures: number }>>`
    INSERT INTO "LoginAttempt" ("key", "failures", "windowStartedAt", "blockedUntil", "lastFailureAt", "updatedAt")
    VALUES (${key}, 1, (${now}::timestamptz AT TIME ZONE 'UTC'), NULL, (${now}::timestamptz AT TIME ZONE 'UTC'), (${now}::timestamptz AT TIME ZONE 'UTC'))
    ON CONFLICT ("key") DO UPDATE SET
      "failures" = CASE
        WHEN "LoginAttempt"."windowStartedAt" <= (${windowCutoff}::timestamptz AT TIME ZONE 'UTC') THEN 1
        ELSE "LoginAttempt"."failures" + 1
      END,
      "windowStartedAt" = CASE
        WHEN "LoginAttempt"."windowStartedAt" <= (${windowCutoff}::timestamptz AT TIME ZONE 'UTC') THEN (${now}::timestamptz AT TIME ZONE 'UTC')
        ELSE "LoginAttempt"."windowStartedAt"
      END,
      "blockedUntil" = CASE
        WHEN "LoginAttempt"."windowStartedAt" <= (${windowCutoff}::timestamptz AT TIME ZONE 'UTC') THEN NULL
        ELSE "LoginAttempt"."blockedUntil"
      END,
      "lastFailureAt" = (${now}::timestamptz AT TIME ZONE 'UTC'),
      "updatedAt" = (${now}::timestamptz AT TIME ZONE 'UTC')
    RETURNING "failures"
  `;
  return (row?.failures ?? 0) > max;
}

/** Check whether a rate-limit key has already reached `max` within `windowMs` without incrementing it. */
export async function isRateLimited(key: string, max: number, windowMs: number, now = new Date()): Promise<boolean> {
  const row = await prisma.loginAttempt.findUnique({ where: { key } });
  if (!row) return false;
  if (now.getTime() - row.windowStartedAt.getTime() >= windowMs) {
    await prisma.loginAttempt.deleteMany({ where: { key } }).catch(() => undefined);
    return false;
  }
  return row.failures >= max;
}

/** Clear a rate-limit counter key. */
export async function rateLimitReset(key: string): Promise<void> {
  await prisma.loginAttempt.deleteMany({ where: { key } });
}

/**
 * Best-effort client IP from trusted proxy headers.
 * Precedence: Netlify (`x-nf-client-connection-ip`), Cloudflare (`cf-connecting-ip`),
 * `x-real-ip`, and only last the leftmost `x-forwarded-for`.
 */
export function clientIp(headers: Headers): string {
  const nf = headers.get("x-nf-client-connection-ip")?.trim();
  if (nf) return nf;
  const cf = headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const fwd = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || "unknown";
}
