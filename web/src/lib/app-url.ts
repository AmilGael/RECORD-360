/**
 * Resolve APP_URL at link-build time (never at module import / build time).
 * In production (`NODE_ENV === "production"`), APP_URL must be configured as an
 * explicit `https://` URL so email links and verification QR codes never ship
 * broken relative or localhost URLs.
 */
export function resolveAppUrl(opts: { devFallback?: string } = {}): string {
  const raw = process.env.APP_URL?.trim();
  if (process.env.NODE_ENV === "production") {
    if (!raw) {
      throw new Error("APP_URL must be set to an https:// URL in production.");
    }
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      throw new Error(`APP_URL must be a valid https:// URL in production (got "${raw}").`);
    }
    if (parsed.protocol !== "https:") {
      throw new Error(`APP_URL must use https:// in production (got "${parsed.protocol}").`);
    }
    return raw.replace(/\/+$/, "");
  }
  return (raw || opts.devFallback || "").replace(/\/+$/, "");
}
