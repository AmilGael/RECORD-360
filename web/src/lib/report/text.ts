// What every PDF shares in the requester's language (owner decision 3B): labels,
// Santo Domingo times and ASCII-safe text. Text people wrote is never translated.
import { dictionaries, type Lang } from "@/i18n/dictionaries";
import { formatRecordTime } from "@/lib/format/datetime";

/**
 * pdfkit's built-in fonts only cover a Latin subset, so text is reduced to
 * ASCII: accents are dropped, typographic punctuation is flattened. The middle
 * dot stays out of reach of this on purpose; separators are added after.
 */
export function sanitizePdfText(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/[^\x00-\x7F]/g, "");
}

/** The PDF labels of a language, already safe to hand to pdfkit. */
export function pdfLabels(lang: Lang): (typeof dictionaries)["es"]["pdf"] {
  const entries = Object.entries(dictionaries[lang].pdf).map(([key, value]) => [key, sanitizePdfText(value)]);
  return Object.fromEntries(entries) as (typeof dictionaries)["es"]["pdf"];
}

/** A moment as the app shows it. NFKD turns Intl's narrow spaces into plain ones. */
export function pdfTime(date: Date, lang: Lang): string {
  return sanitizePdfText(formatRecordTime(date, lang));
}

export function pdfAttachmentCount(count: number, lang: Lang): string {
  const L = pdfLabels(lang);
  return `${count} ${count === 1 ? L.attachmentOne : L.attachmentMany}`;
}

/** An unknown stored value (older row) prints as it is rather than as blank. */
function named(map: Record<string, string>, value: string): string {
  return sanitizePdfText(map[value] ?? value);
}

export const pdfCategory = (value: string, lang: Lang) => named(dictionaries[lang].composer.categories, value);
export const pdfChangeState = (value: string, lang: Lang) => named(dictionaries[lang].changes.states, value);
export const pdfRole = (value: string, lang: Lang) => named(dictionaries[lang].admin.roles, value);
