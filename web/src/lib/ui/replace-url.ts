const NEXT_INTERNAL_KEYS = new Set(["__NA", "_N", "__PRIVATE_NEXTJS_INTERNALS_TREE"]);

/**
 * Copy app-owned keys from `currentState` (such as `{ sheet: true }`) while
 * omitting Next.js's internal router markers. Next 15.5's patched
 * `history.replaceState` skips router URL syncing when `__NA` or `_N` is
 * present, and re-copies its own internals back in when they are omitted.
 */
export function preservedHistoryState(currentState: unknown): Record<string, unknown> | null {
  if (!currentState || typeof currentState !== "object" || Array.isArray(currentState)) {
    return null;
  }
  const out: Record<string, unknown> = {};
  let hasKeys = false;
  for (const [key, value] of Object.entries(currentState)) {
    if (NEXT_INTERNAL_KEYS.has(key)) continue;
    out[key] = value;
    hasKeys = true;
  }
  return hasKeys ? out : null;
}

export type ReplaceHistoryLike = {
  readonly state: unknown;
  replaceState(data: unknown, unused: string, url?: string | URL | null): void;
};

/**
 * Update the current URL via `history.replaceState` without clobbering
 * existing app history state (notably `{ sheet: true }`) and while letting
 * Next.js sync its router URL.
 */
export function replaceUrlPreservingState(
  url: string | URL,
  hist: ReplaceHistoryLike = window.history,
): void {
  hist.replaceState(preservedHistoryState(hist.state), "", url);
}
