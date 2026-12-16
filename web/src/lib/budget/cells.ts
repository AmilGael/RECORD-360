/** One spreadsheet cell, already split into display text and a real number. */

export type BudgetCell = {
  /** Formatted display. Codes use this, never the raw binary value. */
  w?: string;
  /** Set only when the cell is a number, not text that looks like one. */
  n?: number;
  /** Excel error such as "#REF!". */
  error?: string;
  /** A formula whose cached value is missing. */
  uncached?: boolean;
  /** A number typed into the cell, not a formula result. */
  typed?: boolean;
};

export type BudgetGrid = {
  /** Sheet name as stored, including spaces. */
  name: string;
  hidden?: boolean;
  /** 0-based indexes of rows the sheet hides. Counted, never classified. */
  hiddenRows?: number[];
  rows: BudgetCell[][];
};

export type ColumnMap = {
  code: number | null;
  description: number | null;
  unit: number | null;
  quantity: number | null;
};

export type DecimalMark = "dot" | "comma";

export const NAME_MAX = 200;
export const DESCRIPTION_MAX = 2000;
export const LINE_MAX = 1000;
export const FILE_MAX_BYTES = 10 * 1024 * 1024;
export const MAX_SHEET_ROWS = 5000;
export const MAX_SHEET_COLS = 100;

export class BudgetReadError extends Error {
  constructor(readonly code: "password" | "format" | "size") {
    super(code);
    this.name = "BudgetReadError";
  }
}

/** DECIMAL(14,3): 11 digits before the point and 3 after. */
export const QUANTITY_ABS_MAX = 99_999_999_999.999;

export function cellText(cell: BudgetCell | undefined): string {
  if (!cell || cell.error) return "";
  return (cell.w ?? "").replace(/\s+/g, " ").trim();
}

export function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function colLetter(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function cleanBloqueName(sheetName: string): string {
  let name = sheetName.trim().replace(/\s+/g, " ");
  name = name.replace(/^\d+\s*[.)]\s*/, "");
  name = name.replace(/\.$/, "").trim();
  return name || sheetName.trim();
}
