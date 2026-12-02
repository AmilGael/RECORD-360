// How old the figures on screen are, and how long a load has taken. Nothing is
// cached: production is serverless, so one instance cannot clear another's
// memory, and a data version cheap enough to key a cache on does not exist.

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
