import type { DecimalMark } from "./cells";

const NUMBER_TEXT = /^-?\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?$|^-?\d+[.,]\d+$|^-?\d+$/;

export function looksLikeQuantityText(value: string): boolean {
  return NUMBER_TEXT.test(value.replace(/\s/g, ""));
}

function groupsOfThree(text: string, sep: "." | ","): boolean {
  const parts = text.replace(/^-/, "").split(sep);
  if (parts.length < 2) return false;
  return parts.slice(1).every((part) => part.length === 3);
}

/**
 * How text quantities in this file mark decimals.
 * A token with both separators, or a single separator whose tail is not 3
 * digits, decides the mark. Tokens like "1.250" alone do not.
 */
export function detectDecimal(samples: string[]): { mark: DecimalMark | null; ambiguous: string[] } {
  const decisive = new Set<DecimalMark>();
  const ambiguous: string[] = [];
  for (const raw of samples) {
    const text = raw.replace(/\s/g, "");
    if (!NUMBER_TEXT.test(text)) continue;
    const dots = text.split(".").length - 1;
    const commas = text.split(",").length - 1;
    if (dots > 0 && commas > 0) {
      decisive.add(text.lastIndexOf(".") > text.lastIndexOf(",") ? "dot" : "comma");
      continue;
    }
    const sep = dots > 0 ? "." : commas > 0 ? "," : "";
    if (!sep) continue;
    if (groupsOfThree(text, sep)) {
      ambiguous.push(raw.trim());
      continue;
    }
    decisive.add(sep === "." ? "dot" : "comma");
  }
  if (decisive.size === 1) return { mark: [...decisive][0], ambiguous: [] };
  if (decisive.size > 1 || ambiguous.length > 0) {
    return { mark: null, ambiguous: [...new Set(ambiguous)].slice(0, 4) };
  }
  return { mark: null, ambiguous: [] };
}

/** Parse a text quantity once the import's decimal mark is chosen. */
export function parseQuantityText(raw: string, mark: DecimalMark): number | null {
  const text = raw.replace(/\s/g, "");
  if (!text || !NUMBER_TEXT.test(text)) return null;
  const decimalSep = mark === "dot" ? "." : ",";
  const thousandsSep = mark === "dot" ? "," : ".";
  const hasDot = text.includes(".");
  const hasComma = text.includes(",");
  let normalized = text;
  if (hasDot && hasComma) {
    const decimal = text.lastIndexOf(".") > text.lastIndexOf(",") ? "." : ",";
    const thousands = decimal === "." ? "," : ".";
    normalized = strip(text, thousands).replace(decimal, ".");
  } else if (text.includes(thousandsSep)) {
    normalized = strip(text, thousandsSep);
  } else if (text.includes(decimalSep)) {
    const last = text.lastIndexOf(decimalSep);
    normalized = `${strip(text.slice(0, last), decimalSep)}.${text.slice(last + 1)}`;
  }
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

function strip(value: string, sep: string): string {
  return value.split(sep).join("");
}

/** The same token under both choices, for the preview. */
export function previewDecimal(raw: string): { dot: number | null; comma: number | null } {
  return { dot: parseQuantityText(raw, "dot"), comma: parseQuantityText(raw, "comma") };
}
