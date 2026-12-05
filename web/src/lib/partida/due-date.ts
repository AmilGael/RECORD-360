// A partida's due date is a calendar day, not an instant: stored as DATE, read
// back by Prisma as UTC midnight, and passed around as "YYYY-MM-DD". "Past due"
// means before today on the app clock (Santo Domingo). Client-safe.
import { UserError } from "@/lib/errors/user-error";
import { startOfDayUtc, zonedDate } from "@/lib/time/zone";

type Lang = "es" | "en";

/** Form value to the stored value: null for blank, UserError for anything that is not a real day. */
export function parseDueDate(raw: unknown): Date | null {
  const value = String(raw ?? "").trim();
  if (!value) return null;
  try {
    startOfDayUtc(value); // validates the shape and that the day exists
  } catch {
    throw new UserError("invalidDueDate");
  }
  return new Date(`${value}T00:00:00Z`);
}

export function dueDateIso(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

export function isPastDue(iso: string, now: Date = new Date()): boolean {
  return iso < zonedDate(now);
}

/** Today's calendar day as the stored type, for "dueDate before today" queries. */
export function todayAsStoredDate(now: Date = new Date()): Date {
  return new Date(`${zonedDate(now)}T00:00:00Z`);
}

/** "9 mar 2027" in Spanish, "Mar 9, 2027" in English. Formatted in UTC so the day never shifts. */
export function formatDueDate(iso: string, lang: Lang): string {
  return new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}
