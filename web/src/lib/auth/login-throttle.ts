import { prisma } from "@/lib/db";
import { normalizeEmail } from "@/lib/auth/email";
import { clientIp } from "@/lib/auth/rate-limit";

const WINDOW_MS = 15 * 60_000;
const MAX_FAILURES = 5;
export const EMAIL_THROTTLE_MAX_FAILURES = 20;

export function loginThrottleKey(email: string, request: Request) {
  const normalizedEmail = normalizeEmail(email);
  const ip = clientIp(request.headers);
  return `${normalizedEmail}|${ip}`;
}

export function loginEmailThrottleKey(email: string) {
  const normalizedEmail = normalizeEmail(email);
  return `email:${normalizedEmail}`;
}

export async function loginThrottleBlocked(key: string, now = new Date(), maxFailures = MAX_FAILURES) {
  const row = await prisma.loginAttempt.findUnique({ where: { key } });
  if (!row) return false;
  if (row.blockedUntil && row.blockedUntil > now) return true;
  if (now.getTime() - row.windowStartedAt.getTime() >= WINDOW_MS) {
    await prisma.loginAttempt.delete({ where: { key } }).catch(() => undefined);
    return false;
  }
  return row.failures >= maxFailures;
}

export async function loginThrottleFailure(key: string, now = new Date(), maxFailures = MAX_FAILURES) {
  const windowCutoff = new Date(now.getTime() - WINDOW_MS);
  const blockUntil = new Date(now.getTime() + WINDOW_MS);
  const initialBlock = maxFailures <= 1 ? blockUntil : null;

  const [row] = await prisma.$queryRaw<Array<{ failures: number; blockedUntil: Date | null }>>`
    INSERT INTO "LoginAttempt" ("key", "failures", "windowStartedAt", "blockedUntil", "lastFailureAt", "updatedAt")
    VALUES (${key}, 1, ${now}, CAST(${initialBlock} AS TIMESTAMP(3)), ${now}, ${now})
    ON CONFLICT ("key") DO UPDATE SET
      "failures" = CASE
        WHEN "LoginAttempt"."windowStartedAt" <= ${windowCutoff} THEN 1
        ELSE "LoginAttempt"."failures" + 1
      END,
      "windowStartedAt" = CASE
        WHEN "LoginAttempt"."windowStartedAt" <= ${windowCutoff} THEN ${now}
        ELSE "LoginAttempt"."windowStartedAt"
      END,
      "blockedUntil" = CASE
        WHEN "LoginAttempt"."windowStartedAt" <= ${windowCutoff} THEN CAST(${initialBlock} AS TIMESTAMP(3))
        WHEN "LoginAttempt"."failures" + 1 >= ${maxFailures} THEN ${blockUntil}
        ELSE "LoginAttempt"."blockedUntil"
      END,
      "lastFailureAt" = ${now},
      "updatedAt" = ${now}
    RETURNING "failures", "blockedUntil"
  `;

  const failures = row?.failures ?? 1;
  const blockedUntil = row?.blockedUntil ?? null;
  return { failures, blocked: Boolean(blockedUntil && blockedUntil > now) };
}

export async function loginThrottleReset(key: string) {
  await prisma.loginAttempt.deleteMany({ where: { key } });
}

