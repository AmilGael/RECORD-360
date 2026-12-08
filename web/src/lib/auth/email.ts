import { UserError } from "@/lib/errors/user-error";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_DISALLOWED_RE = /[\p{Cc}\p{Cf}]/u;

/** Canonical form of an email for lookups, throttle keys and storage. */
export function normalizeEmail(raw: unknown): string {
  return String(raw ?? "").trim().toLowerCase().normalize("NFC");
}

/** Validate and normalize an email address (rejects control/format chars, >254 chars, malformed addresses). */
export function parseEmail(raw: unknown): string {
  const rawStr = String(raw ?? "");
  if (EMAIL_DISALLOWED_RE.test(rawStr)) {
    throw new UserError("invalidEmail");
  }
  const email = normalizeEmail(rawStr);
  if (!email || email.length > 254 || EMAIL_DISALLOWED_RE.test(email) || !EMAIL_RE.test(email)) {
    throw new UserError("invalidEmail");
  }
  return email;
}
