// Display dates and times for the localized inputs. The value that is submitted
// stays "YYYY-MM-DD" or "YYYY-MM-DDTHH:mm", which is what the server already
// parses. Spanish shows the day first and "4:42 p. m."; English shows the
// month first and "4:42 PM".

type Lang = "es" | "en";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const SLOTS = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function realDay(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || year < 1000) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
}

function slotsToIso(text: string, lang: Lang): string {
  const m = SLOTS.exec(text.trim());
  if (!m) return "";
  const first = Number(m[1]);
  const second = Number(m[2]);
  const year = Number(m[3]);
  const day = lang === "es" ? first : second;
  const month = lang === "es" ? second : first;
  if (!realDay(year, month, day)) return "";
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function isoDateToDisplay(iso: string, lang: Lang): string {
  const m = ISO_DATE.exec(iso);
  if (!m) return "";
  return lang === "es" ? `${m[3]}/${m[2]}/${m[1]}` : `${m[2]}/${m[3]}/${m[1]}`;
}

/** "dd/mm/aaaa" in Spanish, "mm/dd/yyyy" in English, or an ISO date as itself. */
export function displayDateToIso(text: string, lang: Lang): string {
  const raw = text.trim();
  if (!raw) return "";
  if (ISO_DATE.test(raw)) {
    const [year, month, day] = raw.split("-").map(Number);
    return realDay(year, month, day) ? raw : "";
  }
  return slotsToIso(raw, lang);
}

function clock(hour24: number, minute: number, lang: Lang): string {
  const suffix = lang === "es" ? (hour24 < 12 ? "a. m." : "p. m.") : (hour24 < 12 ? "AM" : "PM");
  const hour = hour24 % 12 || 12;
  return `${hour}:${pad(minute)} ${suffix}`;
}

export function localToDisplayDateTime(local: string, lang: Lang): string {
  const m = ISO_LOCAL.exec(local);
  if (!m) return "";
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  if (!realDay(year, month, day) || hour > 23 || minute > 59) return "";
  return `${isoDateToDisplay(`${m[1]}-${m[2]}-${m[3]}`, lang)}, ${clock(hour, minute, lang)}`;
}

function hour24(hour12: number, afternoon: boolean): number | null {
  if (hour12 < 1 || hour12 > 12) return null;
  if (hour12 === 12) return afternoon ? 12 : 0;
  return afternoon ? hour12 + 12 : hour12;
}

/** Display text, or a datetime-local value, back to "YYYY-MM-DDTHH:mm". */
export function displayDateTimeToLocal(text: string, lang: Lang): string {
  const raw = text.trim();
  if (!raw) return "";
  const machine = ISO_LOCAL.exec(raw);
  if (machine) {
    const year = Number(machine[1]);
    const month = Number(machine[2]);
    const day = Number(machine[3]);
    const hour = Number(machine[4]);
    const minute = Number(machine[5]);
    if (!realDay(year, month, day) || hour > 23 || minute > 59) return "";
    return raw;
  }
  const spoken = lang === "es"
    ? /^(\d{1,2})\/(\d{1,2})\/(\d{4}),\s+(\d{1,2}):(\d{2})\s+([ap])\.\s*m\.$/i.exec(raw)
    : /^(\d{1,2})\/(\d{1,2})\/(\d{4}),\s+(\d{1,2}):(\d{2})\s+(AM|PM)$/i.exec(raw);
  if (!spoken) return "";
  const date = slotsToIso(`${spoken[1]}/${spoken[2]}/${spoken[3]}`, lang);
  if (!date) return "";
  const minute = Number(spoken[5]);
  if (minute > 59) return "";
  const afternoon = lang === "es" ? spoken[6].toLowerCase() === "p" : spoken[6].toUpperCase() === "PM";
  const hour = hour24(Number(spoken[4]), afternoon);
  if (hour == null) return "";
  return `${date}T${pad(hour)}:${pad(minute)}`;
}
