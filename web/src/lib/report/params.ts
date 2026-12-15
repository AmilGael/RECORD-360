/**
 * Shared parameter helpers for deterministic report routes (R2.1).
 * Kept in lib/ so route files export only HTTP handlers (Next.js build
 * constraint: extra exports from route files cause build failures).
 */

import { endOfDayUtc, isDateOnly, startOfDayUtc, zonedWallTimeToUtc } from "@/lib/time/zone";

/** Parse a from/to date query param. Returns null if absent, "invalid" if not a valid date.
 * Only strict YYYY-MM-DD and YYYY-MM-DDTHH:mm(:ss) values (interpreted in
 * APP_TIME_ZONE) are accepted. A date-only value is the whole local day:
 * "from" starts at local midnight, "to" ends at the next local midnight − 1 ms.
 */
export function parseRangeParam(url: URL, key: "from" | "to"): Date | null | "invalid" {
  const raw = url.searchParams.get(key);
  if (!raw) return null;
  return parseRangeValue(raw, key);
}

/** Shared by the report routes and the informe action (see parseRangeParam). */
export function parseRangeValue(raw: string, key: "from" | "to"): Date | "invalid" {
  const trimmed = raw.trim();
  if (isDateOnly(trimmed)) {
    try {
      return key === "from" ? startOfDayUtc(trimmed) : endOfDayUtc(trimmed);
    } catch {
      return "invalid";
    }
  }
  try {
    return zonedWallTimeToUtc(trimmed);
  } catch {
    return "invalid";
  }
}

/** Sanitize a string for use in a Content-Disposition filename. */
export function sanitizeFilename(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // strip combining diacritics
    .replace(/[^a-zA-Z0-9._-]/g, "-")
    .replace(/-{2,}/g, "-")
    .slice(0, 80);
}

export const SEAL_WARNING_HEADER = "X-Seal-Warning";

/** Fold diacritics and non-ASCII bytes so an HTTP header value stays printable ASCII (RFC 9110). */
export function asciiHeaderValue(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]+/g, " ")
    .trim();
}

/** Production invariant: an exported PDF may never be emitted without its seal. */
export function missingSealResponse(message: string): Response {
  return new Response(message, {
    status: 409,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      [SEAL_WARNING_HEADER]: asciiHeaderValue(message),
    },
  });
}
