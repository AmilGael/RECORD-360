/**
 * CSRF guard for cookie-authenticated POST route handlers (server actions get
 * Next's own Origin check; plain route handlers do not). A request is
 * cross-origin when it carries an Origin header that differs from the app's
 * origin: APP_URL when set, else the request's own origin. Requests without an
 * Origin header (same-origin GETs, non-browser clients) are not blocked here.
 */
export function isCrossOriginRequest(request: Request, appUrl: string | undefined = process.env.APP_URL): boolean {
  const origin = request.headers.get("origin");
  if (origin === null) return false;

  let expected: string;
  try {
    expected = appUrl?.trim() ? new URL(appUrl.trim()).origin : new URL(request.url).origin;
  } catch {
    expected = new URL(request.url).origin;
  }

  try {
    return new URL(origin).origin !== expected;
  } catch {
    // "null" (sandboxed frames, some redirects) or garbage: not our origin.
    return true;
  }
}
