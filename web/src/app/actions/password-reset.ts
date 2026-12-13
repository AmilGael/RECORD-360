"use server";
import { headers } from "next/headers";
import { after } from "next/server";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { sendBestEffort } from "@/lib/email";
import { passwordResetLinkEmail } from "@/lib/email/templates";
import { rateLimit, clientIp } from "@/lib/auth/rate-limit";
import { loginEmailThrottleKey } from "@/lib/auth/login-throttle";
import { createToken, verifyToken, consumeTokens, resetUrl } from "@/lib/auth/tokens";
import { MIN_PASSWORD_LENGTH, validatePassword } from "@/lib/auth/password-policy";
import { normalizeEmail } from "@/lib/auth/email";
import { findLoginUser } from "@/lib/auth/credentials";
import { writeAudit } from "@/lib/audit/log";
import { TokenPurpose } from "@prisma/client";
import { userText } from "@/lib/errors/form-result";

export type ForgotPasswordState = { status: "idle" | "sent" | "error"; message?: string };
export type ResetPasswordState = { status: "idle" | "error"; message?: string };

const NEUTRAL: ForgotPasswordState = { status: "sent" };
const WINDOW_MS = 60 * 60_000;
const REQUEST_MAX = 5;
const RESET_MAX = 10;
const EMAIL_REQUEST_MAX = 3;

export async function requestPasswordReset(
  _prev: ForgotPasswordState,
  formData: FormData,
): Promise<ForgotPasswordState> {
  const ip = clientIp(await headers());
  if (await rateLimit(`reset:${ip}`, REQUEST_MAX, WINDOW_MS)) {
    return { status: "error", message: await userText("tooManyAttempts") };
  }

  // Honeypot: real users never fill this hidden field.
  if (String(formData.get("company_site") ?? "").trim() !== "") return NEUTRAL;

  const email = normalizeEmail(formData.get("email"));
  if (!email) return { status: "error", message: await userText("emailRequired") };
  // No real address is longer; also keeps the rate-limit key under the index size limit.
  if (email.length > 254) return NEUTRAL;
  // Per-address cap so one inbox can't be flooded from many IPs. Same neutral
  // answer as success, so the limit reveals nothing about the account.
  if (await rateLimit(`reset:email:${email}`, EMAIL_REQUEST_MAX, WINDOW_MS)) return NEUTRAL;

  // Enumeration-safe: unknown, unactivated, or disabled accounts get the same
  // neutral answer and no token. Unactivated users must use their activation link.
  // Reuse login's lookup so a single legacy mixed-case email still matches.
  const user = await findLoginUser(email);
  if (!user || !user.emailVerifiedAt || user.disabledAt) return NEUTRAL;

  const raw = await createToken(user.id, TokenPurpose.PASSWORD_RESET);
  const url = resetUrl(raw);
  // Send after the response, like the requestAccess operator notice: keeps the
  // eligible/ineligible branches at comparable latency and non-blocking.
  after(() => sendBestEffort(passwordResetLinkEmail(user.email, user.name, url)));
  return NEUTRAL;
}

class ResetRaceError extends Error {}

export async function resetPassword(
  _prev: ResetPasswordState,
  formData: FormData,
): Promise<ResetPasswordState> {
  const ip = clientIp(await headers());
  if (await rateLimit(`resetpw:${ip}`, RESET_MAX, WINDOW_MS)) {
    return { status: "error", message: await userText("tooManyAttempts") };
  }

  const token = String(formData.get("token") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");

  const policy = validatePassword(password);
  if (!policy.ok) return { status: "error", message: await userText(policy.key, { min: MIN_PASSWORD_LENGTH }) };
  if (password !== confirm) return { status: "error", message: await userText("passwordMismatch") };

  const valid = await verifyToken(token, TokenPurpose.PASSWORD_RESET);
  if (!valid) return { status: "error", message: await userText("linkInvalid") };

  // Disable is the system's revocation primitive: a token minted while the account
  // was active must not stay redeemable after the account is disabled. Same generic
  // message as an invalid token — indistinguishable from the outside.
  const user = await prisma.user.findUnique({ where: { id: valid.userId } });
  if (!user || user.disabledAt) return { status: "error", message: await userText("linkInvalid") };

  const passwordHash = await bcrypt.hash(password, 10);
  try {
    await prisma.$transaction(async (tx) => {
      const now = new Date();
      // Atomically claim THIS token (same race guard as activateAccount).
      const claimed = await tx.verificationToken.updateMany({
        where: { id: valid.id, consumedAt: null },
        data: { consumedAt: now },
      });
      if (claimed.count !== 1) throw new ResetRaceError();
      await consumeTokens(tx, valid.userId, TokenPurpose.PASSWORD_RESET, now);
      // Deliberately does NOT touch emailVerifiedAt: reset never activates an account.
      // Guard on disabledAt: null so a concurrent disable aborts cleanly.
      const updated = await tx.user.updateMany({
        where: { id: valid.userId, disabledAt: null },
        // Revokes every session that existed before the reset.
        data: { passwordHash, sessionVersion: { increment: 1 } },
      });
      if (updated.count !== 1) throw new ResetRaceError();
      await writeAudit(tx, {
        companyId: user.companyId,
        actorId: user.id,
        action: "user.password_reset_self",
        targetType: "User",
        targetId: user.id,
        summary: `Contraseña restablecida mediante enlace (${user.email})`,
      });
    });
  } catch (err) {
    if (err instanceof ResetRaceError) {
      return { status: "error", message: await userText("linkInvalid") };
    }
    throw err;
  }

  // A user locked out of login who proves mailbox ownership gets their login
  // lockout lifted on every IP and on the email-only throttle key. Only this
  // email's keys: never other accounts, never the IP-scoped resetpw:/reset:
  // limiters. Prisma's startsWith is a SQL LIKE that leaves "_" (common in
  // emails) as a wildcard, so candidates are re-checked literally before deleting.
  const prefix = `${normalizeEmail(user.email)}|`;
  const emailThrottleKey = loginEmailThrottleKey(user.email);
  const candidates = await prisma.loginAttempt.findMany({ where: { key: { startsWith: prefix } }, select: { key: true } });
  const keys = [...candidates.map((c) => c.key).filter((k) => k.startsWith(prefix)), emailThrottleKey];
  if (keys.length) await prisma.loginAttempt.deleteMany({ where: { key: { in: keys } } });

  redirect("/login?reset=1");
}
