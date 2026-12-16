import { BudgetReadError, MAX_SHEET_COLS, MAX_SHEET_ROWS, type BudgetCell, type BudgetGrid } from "./cells";

/** UTF-8 when the bytes are valid UTF-8 (a BOM is stripped). Otherwise Windows-1252. */
export function decodeCsv(bytes: Uint8Array): string {
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const body = bom ? bytes.subarray(3) : bytes;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(body);
  } catch {
    return new TextDecoder("windows-1252").decode(body);
  }
}

export function csvSeparator(text: string): "," | ";" {
  const sample = text.split(/\r?\n/).slice(0, 8).join("\n");
  let commas = 0;
  let semis = 0;
  for (const char of sample) {
    if (char === ",") commas += 1;
    else if (char === ";") semis += 1;
  }
  return semis > commas ? ";" : ",";
}

/** Quoted CSV. A doubled quote inside quotes is one quote. Enforces row and column caps. */
export function parseCsv(text: string, separator = csvSeparator(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let lineCount = 0;

  const pushField = () => {
    if (row.length >= MAX_SHEET_COLS) throw new BudgetReadError("size");
    row.push(field);
    field = "";
  };

  const finishRow = () => {
    lineCount += 1;
    if (lineCount > MAX_SHEET_ROWS) throw new BudgetReadError("size");
    if (row.some((cell) => cell.trim())) rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += char;
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === separator) {
      pushField();
      continue;
    }
    if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      pushField();
      finishRow();
      continue;
    }
    field += char;
  }
  if (field || row.length) {
    pushField();
    finishRow();
  }
  return rows;
}

export function csvGrid(name: string, bytes: Uint8Array): BudgetGrid {
  const text = decodeCsv(bytes);
  const rows: BudgetCell[][] = parseCsv(text).map((line) => line.map((value) => ({ w: value.trim() })));
  return { name, rows };
}
