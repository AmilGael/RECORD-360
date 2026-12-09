// Browser-side helpers for <input type="datetime-local">. Its value is a wall
// time on the DEVICE clock with no offset; only the browser knows that zone,
// so the conversion to an instant happens here, before anything leaves the
// page. The server reads offset-less values in APP_TIME_ZONE instead.
import { useEffect, useState } from "react";

/** datetime-local value → ISO instant with Z, or "" when empty/invalid. */
export function datetimeLocalToIso(value: string): string {
  const v = value.trim();
  if (!v) return "";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

/** An instant as a datetime-local value ("YYYY-MM-DDTHH:mm") on the device clock. */
export function datetimeLocalValue(date: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}`;
}

export type ClientReminderCheck =
  | { ok: true; iso: string | null }
  | { ok: false; reason: "invalid" | "past" };

/**
 * Validate an optional reminder datetime-local value on the client before
 * enqueueing. Blank → `{ ok: true, iso: null }`. Unparseable → `"invalid"`.
 * Not strictly in the future relative to `nowMs` → `"past"`.
 */
export function validateClientReminder(value: string, nowMs: number = Date.now()): ClientReminderCheck {
  const v = value.trim();
  if (!v) return { ok: true, iso: null };
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return { ok: false, reason: "invalid" };
  if (d.getTime() <= nowMs) return { ok: false, reason: "past" };
  return { ok: true, iso: d.toISOString() };
}

const MIN_REFRESH_MS = 30_000;

/**
 * `min` for a future-only datetime-local input: one minute from now on the
 * device clock. Undefined until mounted — the server renders in UTC and has no
 * idea of the device's zone, so computing it during render would differ
 * between server and client markup. Refreshes periodically and on window focus
 * / tab visibility so an open tab does not keep a stale minimum.
 */
export function useDatetimeLocalMin(): string | undefined {
  const [min, setMin] = useState<string | undefined>(undefined);
  useEffect(() => {
    const refresh = () => setMin(datetimeLocalValue(new Date(Date.now() + 60_000)));
    const onVisibility = () => {
      if (!document.hidden) refresh();
    };
    refresh();
    const timer = window.setInterval(refresh, MIN_REFRESH_MS);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
  return min;
}
