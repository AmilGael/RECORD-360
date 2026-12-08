export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_BYTES = 72;

export function validatePassword(
  pw: string,
): { ok: true } | { ok: false; key: "passwordTooShort" | "passwordTooLong" } {
  if (pw.length < MIN_PASSWORD_LENGTH) return { ok: false, key: "passwordTooShort" };
  if (Buffer.byteLength(pw, "utf8") > MAX_PASSWORD_BYTES) return { ok: false, key: "passwordTooLong" };
  return { ok: true };
}
