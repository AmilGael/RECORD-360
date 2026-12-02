const buckets = new Map<string, { at: number; value: unknown }>();

export const OBRA_CACHE_TTL_MS = 60_000;

export function clearObraCache(): void {
  buckets.clear();
}

/** One entry per company and obra. A miss in another company never reads this one. */
export async function cachedByObra<T>(
  key: string,
  now: number,
  ttlMs: number,
  load: () => Promise<T>,
): Promise<{ value: T; generatedAt: number }> {
  const hit = buckets.get(key);
  if (hit && now - hit.at < ttlMs) return { value: hit.value as T, generatedAt: hit.at };
  const value = await load();
  buckets.set(key, { at: now, value });
  return { value, generatedAt: now };
}

export function updatedAgoLabel(
  generatedAt: number,
  now: number,
  copy: { justNow: string; minutes: string },
): string {
  const minutes = Math.floor(Math.max(0, now - generatedAt) / 60_000);
  if (minutes < 1) return copy.justNow;
  return copy.minutes.replaceAll("{count}", String(minutes));
}

/** Blank under 1s, skeleton until 10s, then a message. */
export function slowLoadPhase(elapsedMs: number): "wait" | "skel" | "slow" {
  if (elapsedMs < 1_000) return "wait";
  if (elapsedMs < 10_000) return "skel";
  return "slow";
}
