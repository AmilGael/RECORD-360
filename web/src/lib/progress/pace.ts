import { calendarDaysOpen } from "@/lib/analytics/weeks";

const DAY = 86_400_000;
const WEEK = 7 * DAY;

export type PacePoint = { at: Date; pct: number };

export type Pace = {
  /** Rounded rate in `unit`. */
  rounded: number;
  unit: "day" | "week";
  /** Unrounded points per day, so a day-rate and a week-rate can be ranked together. */
  perDay: number;
};

/** "+23", "0", or "-4". */
export function formatSigned(n: number): string {
  if (n > 0) return `+${n}`;
  return String(n);
}

function valueAt(points: PacePoint[], time: number): number {
  let pct = points[0].pct;
  for (const point of points) {
    if (point.at.getTime() > time) break;
    pct = point.pct;
  }
  return pct;
}

/**
 * Net change over the real elapsed span up to now: the last 14 days, or since
 * the first point when the series is shorter. Measuring to now (not to the last
 * point) keeps an idle partida from reading as fast just because its last save
 * sits right after the window start; the span is never counted as under one
 * day, so two quick saves can't read as thousands of points a day. Under 7 days
 * the rate is per day; from 7 days on it is per week. Null with fewer than 2
 * points, or when the last point is not after the start of that span.
 */
export function paceOf(points: PacePoint[], now: Date): Pace | null {
  if (points.length < 2) return null;
  const ordered = [...points].sort((a, b) => a.at.getTime() - b.at.getTime());
  const last = ordered[ordered.length - 1];
  const first = ordered[0];
  const windowStart = now.getTime() - 14 * DAY;
  const baselineAt = Math.max(first.at.getTime(), windowStart);
  if (last.at.getTime() <= baselineAt) return null;
  const span = Math.max(now.getTime() - baselineAt, DAY);
  const delta = last.pct - valueAt(ordered, baselineAt);
  const perDay = delta / (span / DAY);
  if (span < WEEK) {
    return { rounded: Math.round(perDay), unit: "day", perDay };
  }
  return { rounded: Math.round(perDay * 7), unit: "week", perDay };
}

export function lastChange(points: PacePoint[], zone: string): { delta: number; days: number } | null {
  if (points.length < 2) return null;
  const ordered = [...points].sort((a, b) => a.at.getTime() - b.at.getTime());
  const prev = ordered[ordered.length - 2];
  const last = ordered[ordered.length - 1];
  return { delta: last.pct - prev.pct, days: calendarDaysOpen(prev.at, last.at, zone) };
}

/** Open, between 1 and 99, with a history point at least 14 local days ago. */
export function isStalled(
  progressPct: number,
  completedAt: Date | null,
  points: PacePoint[],
  now: Date,
  zone: string,
): boolean {
  if (completedAt) return false;
  if (progressPct < 1 || progressPct > 99) return false;
  if (points.length === 0) return false;
  const ordered = [...points].sort((a, b) => a.at.getTime() - b.at.getTime());
  return calendarDaysOpen(ordered[ordered.length - 1].at, now, zone) >= 14;
}
