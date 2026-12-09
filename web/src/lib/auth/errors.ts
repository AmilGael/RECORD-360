import { CredentialsSignin } from "next-auth";

/**
 * Thrown from authorize while the email+IP pair is locked out. Auth.js rethrows
 * AuthError subclasses unchanged to a server-side signIn(..., { redirect: false })
 * caller, so login/page.tsx can read `code` and show the lockout message.
 * The lockout applies whether or not the account exists, so the message
 * reveals nothing about which emails are registered.
 */
export class LockedOutSignin extends CredentialsSignin {
  code = "locked";
}

export type LoginErrorCode = "1" | "locked" | "service";

/**
 * Map an error thrown by `signIn("credentials", ...)` to a safe login query
 * code without leaking internals:
 * - LockedOutSignin -> "locked"
 * - CredentialsSignin -> "1" (invalid credentials)
 * - Anything else (e.g. CallbackRouteError when DB is unreachable) -> "service"
 */
export function classifySignInError(err: unknown): LoginErrorCode {
  if (err instanceof CredentialsSignin) {
    return err.code === "locked" ? "locked" : "1";
  }
  const type = typeof err === "object" && err !== null ? (err as { type?: unknown }).type : undefined;
  const code = typeof err === "object" && err !== null ? (err as { code?: unknown }).code : undefined;
  if (type === "CredentialsSignin") {
    return code === "locked" ? "locked" : "1";
  }
  return "service";
}
