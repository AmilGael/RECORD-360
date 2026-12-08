const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
let warned = false;

function warnOnce(message: string) {
  if (warned) return;
  warned = true;
  console.error(`[app-url] ${message}`);
}

/**
 * Resolve APP_URL at link-build time (never at module import / build time).
 * In production a missing, invalid or plain-http (non-localhost) APP_URL is
 * logged loudly, but never throws: a misconfigured setting must not take down
 * every page that renders a QR code or link. Local production builds (e2e, CI)
 * may use http://localhost.
 */
export function resolveAppUrl(opts: { devFallback?: string } = {}): string {
  const raw = process.env.APP_URL?.trim();
  const fallback = (opts.devFallback || "").replace(/\/+$/, "");
  if (process.env.NODE_ENV === "production") {
    if (!raw) {
      warnOnce("APP_URL is not set; email links and QR codes will not point at the live site.");
      return fallback;
    }
    let parsed: URL | null = null;
    try {
      parsed = new URL(raw);
    } catch {
      warnOnce(`APP_URL is not a valid URL (got "${raw}").`);
      return fallback;
    }
    if (parsed.protocol !== "https:" && !LOCAL_HOSTS.has(parsed.hostname)) {
      warnOnce(`APP_URL should use https:// in production (got "${parsed.protocol}//${parsed.host}").`);
    }
  }
  return (raw || fallback).replace(/\/+$/, "");
}
