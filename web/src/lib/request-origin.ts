/**
 * CSRF guard for cookie-authenticated POST route handlers (server actions get
 * Next's own Origin check; plain route handlers do not). A request is
 * cross-origin when it carries an Origin header that matches neither the
 * request's own origin (the host the browser actually used, e.g. a secondary
 * domain) nor APP_URL's origin. Requests without an Origin header are blocked
 * only when the browser marks them Sec-Fetch-Site: cross-site.
 */
export function isCrossOriginRequest(request: Request, appUrl: string | undefined = process.env.APP_URL): boolean {
  const origin = request.headers.get("origin");
  // No Origin: allow non-browser clients, but trust a browser's own cross-site marker.
  if (origin === null) return request.headers.get("sec-fetch-site") === "cross-site";

  let actual: string;
  try {
    actual = new URL(origin).origin;
  } catch {
    // "null" (sandboxed frames, some redirects) or garbage: not our origin.
    return true;
  }
  if (actual === "null") return true;

  const allowed = new Set<string>([new URL(request.url).origin]);
  if (appUrl?.trim()) {
    try {
      allowed.add(new URL(appUrl.trim()).origin);
    } catch {
      // Malformed APP_URL: the request's own origin still applies.
    }
  }
  return !allowed.has(actual);
}
