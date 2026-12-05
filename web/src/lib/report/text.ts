// What every PDF shares in the requester's language (owner decision 3B): labels,
// Santo Domingo times and text the fonts can draw. Text people wrote is never
// translated.
import { dictionaries, type Lang } from "@/i18n/dictionaries";
import { formatRecordTime } from "@/lib/format/datetime";

// pdfkit's built-in fonts are encoded as WinAnsi: printable ASCII, Latin-1 from
// U+00A1, and these characters. Anything else would print as garbage.
const WIN_ANSI_EXTRAS = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";

function drawable(char: string): boolean {
  const code = char.codePointAt(0)!;
  // U+00AD is the invisible soft hyphen, which the font would draw.
  return char === "\n" || (code >= 0x20 && code <= 0x7e) || (code >= 0xa1 && code <= 0xff && code !== 0xad)
    || WIN_ANSI_EXTRAS.includes(char);
}

/** Characters with a plain equivalent that Unicode decomposition does not give. */
const SPELLED: Record<string, string> = {
  "‐": "-", "‑": "-", "‒": "-", "―": "—", "−": "-", "⁄": "/", "→": "->", "←": "<-", "≤": "<=", "≥": ">=", "≠": "!=",
  "Ł": "L", "ł": "l", "Đ": "D", "đ": "d", "μ": "µ",
};

/** A drawable way to write a character the font lacks, or null. */
function spell(char: string): string | null {
  const parts = Array.from(SPELLED[char] ?? char.normalize("NFKD").replace(/\p{M}/gu, ""), (c) => SPELLED[c] ?? c).join("");
  return parts && Array.from(parts).every(drawable) ? parts : null;
}

/**
 * Text as the built-in fonts can print it: accents, ñ and typographic
 * punctuation stay. What the font lacks is spelled plainly when it can be, and
 * otherwise marked with one "?" per run, so nothing vanishes silently. Only the
 * printed copy changes; stored text, hashes and seals are never touched.
 */
export function sanitizePdfText(s: string): string {
  // NFC first: a decomposed "n" plus tilde has to become "ñ".
  const text = s.normalize("NFC").replace(/\r\n?|[\u2028\u2029]/g, "\n").replace(/\t|\p{Zs}/gu, " ");
  let out = "";
  let missing = false;
  for (const char of text) {
    // Controls, joiners, variation selectors and stray marks print nothing.
    if (!drawable(char) && /[\p{Cc}\p{Cf}\p{M}]/u.test(char)) continue;
    const printed = drawable(char) ? char : spell(char);
    if (printed !== null) out += printed;
    else if (!missing) out += "?";
    missing = printed === null;
  }
  return out;
}

/** The PDF labels of a language, already safe to hand to pdfkit. */
export function pdfLabels(lang: Lang): (typeof dictionaries)["es"]["pdf"] {
  const entries = Object.entries(dictionaries[lang].pdf).map(([key, value]) => [key, sanitizePdfText(value)]);
  return Object.fromEntries(entries) as (typeof dictionaries)["es"]["pdf"];
}

/** A moment as the app shows it, with Intl's narrow spaces made plain. */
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
