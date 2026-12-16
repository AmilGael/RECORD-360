// The sealed sentence is always this Spanish line. The feed localizes it at
// read time; the stored bytes stay the evidence, so the pattern has to match
// exactly or the viewer sees the stored text.

export const PROGRESS_ENTRY_RE = /^Avance actualizado: (\d{1,3})% → (\d{1,3})%$/;

/** Postgres twin of PROGRESS_ENTRY_RE. The arrow is the same character. */
export const PROGRESS_ENTRY_SQL = "^Avance actualizado: [0-9]{1,3}% → [0-9]{1,3}%$";

export function progressEntryText(from: number, to: number): string {
  return `Avance actualizado: ${from}% → ${to}%`;
}

export function parseProgressEntry(text: string | null | undefined): { from: number; to: number } | null {
  if (!text) return null;
  const match = PROGRESS_ENTRY_RE.exec(text);
  if (!match) return null;
  const from = Number(match[1]);
  const to = Number(match[2]);
  if (from > 100 || to > 100) return null;
  return { from, to };
}

/**
 * Localized sentence only for a category-less registro whose progressPct is
 * set and whose text is exactly the sealed pattern. Anything else, including
 * a near miss, is the stored text.
 */
export function displayProgressEntry(
  text: string | null | undefined,
  category: string | null | undefined,
  progressPct: number | null | undefined,
  template: string,
): string | null {
  if (text == null) return null;
  if (category != null || progressPct == null) return text;
  const parsed = parseProgressEntry(text);
  if (!parsed) return text;
  return template.replace("{from}", String(parsed.from)).replace("{to}", String(parsed.to));
}
