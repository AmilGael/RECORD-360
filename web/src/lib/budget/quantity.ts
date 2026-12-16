import type { DecimalMark } from "./cells";

function strip(value: string, sep: string): string {
  return value.split(sep).join("");
}

function isValidThousands(unsigned: string, sep: "." | ","): boolean {
  const parts = unsigned.split(sep);
  if (parts.length < 2) return false;
  if (!/^[1-9]\d{0,2}$/.test(parts[0])) return false;
  return parts.slice(1).every((part) => /^\d{3}$/.test(part));
}

export function looksLikeQuantityText(value: string): boolean {
  return parseQuantityText(value, "dot") != null || parseQuantityText(value, "comma") != null;
}

/**
 * How text quantities in this file mark decimals.
 * A token with both separators, multiple valid thousands groups, or a single
 * separator whose tail is not a valid 3-digit thousands group decides the mark.
 * Tokens like "1.250" alone do not. Conflicting decisive marks surface as
 * ambiguous so the import asks the user instead of guessing.
 */
export function detectDecimal(samples: string[]): { mark: DecimalMark | null; ambiguous: string[]; conflict?: boolean } {
  const decisive = new Set<DecimalMark>();
  const dotSamples: string[] = [];
  const commaSamples: string[] = [];
  const ambiguous: string[] = [];

  for (const raw of samples) {
    const text = raw.replace(/\s/g, "");
    if (!text) continue;
    const unsigned = text.startsWith("-") ? text.slice(1) : text;
    if (!/^\d[\d.,]*$/.test(unsigned)) continue;
    const dots = unsigned.split(".").length - 1;
    const commas = unsigned.split(",").length - 1;
    if (dots === 0 && commas === 0) continue;

    if (dots > 0 && commas > 0) {
      if (dots === 1 && unsigned.lastIndexOf(".") > unsigned.lastIndexOf(",")) {
        const [intPart, fracPart] = unsigned.split(".");
        if (isValidThousands(intPart, ",") && /^\d+$/.test(fracPart)) {
          decisive.add("dot");
          dotSamples.push(raw.trim());
        }
      } else if (commas === 1 && unsigned.lastIndexOf(",") > unsigned.lastIndexOf(".")) {
        const [intPart, fracPart] = unsigned.split(",");
        if (isValidThousands(intPart, ".") && /^\d+$/.test(fracPart)) {
          decisive.add("comma");
          commaSamples.push(raw.trim());
        }
      }
      continue;
    }

    const sep: "." | "," = dots > 0 ? "." : ",";
    const count = dots || commas;
    if (count > 1) {
      if (isValidThousands(unsigned, sep)) {
        // Multiple valid thousands groups rule out `sep` as the decimal mark.
        const mark: DecimalMark = sep === "." ? "comma" : "dot";
        decisive.add(mark);
        (mark === "dot" ? dotSamples : commaSamples).push(raw.trim());
      }
      continue;
    }

    if (isValidThousands(unsigned, sep)) {
      ambiguous.push(raw.trim());
      continue;
    }

    const [intPart, fracPart] = unsigned.split(sep);
    if (/^\d+$/.test(intPart) && /^\d+$/.test(fracPart)) {
      const mark: DecimalMark = sep === "." ? "dot" : "comma";
      decisive.add(mark);
      (mark === "dot" ? dotSamples : commaSamples).push(raw.trim());
    }
  }

  if (decisive.size === 1) return { mark: [...decisive][0], ambiguous: [] };
  if (decisive.size > 1) {
    const surfaced = [
      ...new Set(
        [dotSamples[0], commaSamples[0], ...ambiguous, ...dotSamples.slice(1), ...commaSamples.slice(1)].filter(
          (value): value is string => Boolean(value),
        ),
      ),
    ].slice(0, 4);
    return { mark: null, ambiguous: surfaced, conflict: true };
  }
  if (ambiguous.length > 0) {
    return { mark: null, ambiguous: [...new Set(ambiguous)].slice(0, 4) };
  }
  return { mark: null, ambiguous: [] };
}

/** Parse a text quantity once the import's decimal mark is chosen. */
export function parseQuantityText(raw: string, mark: DecimalMark): number | null {
  const text = raw.replace(/\s/g, "");
  if (!text) return null;
  const negative = text.startsWith("-");
  const unsigned = negative ? text.slice(1) : text;
  if (!/^\d[\d.,]*$/.test(unsigned)) return null;

  const decimalSep: "." | "," = mark === "dot" ? "." : ",";
  const thousandsSep: "." | "," = mark === "dot" ? "," : ".";
  const hasDecimal = unsigned.includes(decimalSep);
  const hasThousands = unsigned.includes(thousandsSep);

  let normalized: string;
  if (hasDecimal && hasThousands) {
    const parts = unsigned.split(decimalSep);
    if (parts.length !== 2) return null;
    const [intPart, fracPart] = parts;
    if (!/^\d+$/.test(fracPart) || !isValidThousands(intPart, thousandsSep)) return null;
    normalized = `${strip(intPart, thousandsSep)}.${fracPart}`;
  } else if (hasThousands) {
    if (!isValidThousands(unsigned, thousandsSep)) return null;
    normalized = strip(unsigned, thousandsSep);
  } else if (hasDecimal) {
    const parts = unsigned.split(decimalSep);
    if (parts.length !== 2) return null;
    const [intPart, fracPart] = parts;
    if (!/^\d+$/.test(intPart) || !/^\d+$/.test(fracPart)) return null;
    normalized = `${intPart}.${fracPart}`;
  } else {
    if (!/^\d+$/.test(unsigned)) return null;
    normalized = unsigned;
  }

  const value = Number(negative ? `-${normalized}` : normalized);
  return Number.isFinite(value) ? value : null;
}

/** The same token under both choices, for the preview. */
export function previewDecimal(raw: string): { dot: number | null; comma: number | null } {
  return { dot: parseQuantityText(raw, "dot"), comma: parseQuantityText(raw, "comma") };
}
