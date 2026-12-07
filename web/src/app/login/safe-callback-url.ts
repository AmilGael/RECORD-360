const BASE = "http://x.invalid";
// Backslashes and C0/DEL controls are rewritten or stripped by the URL parser
// ("/\evil.com" becomes "//evil.com", "/a\tpp" becomes "/app"), so a raw value
// carrying any of them is refused before parsing.
const UNSAFE_RAW = /[\\\u0000-\u001f\u007f]/;

/**
 * The post-login redirect target: a same-origin path under /app, or "/app".
 * Validates the parser's normalized path (dot segments resolved), not the raw text.
 */
export function safeCallbackUrl(raw?: string | string[]): string {
  if (typeof raw !== "string" || raw === "" || UNSAFE_RAW.test(raw)) return "/app";
  try {
    const u = new URL(raw, BASE);
    if (u.origin !== BASE) return "/app";
    if (u.pathname !== "/app" && !u.pathname.startsWith("/app/")) return "/app";
    return u.pathname + u.search + u.hash;
  } catch {
    return "/app";
  }
}
