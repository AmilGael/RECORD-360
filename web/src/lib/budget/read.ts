import {
  BudgetReadError,
  FILE_MAX_BYTES,
  MAX_SHEET_COLS,
  MAX_SHEET_ROWS,
  type BudgetCell,
  type BudgetGrid,
} from "./cells";
import { csvGrid } from "./csv";
import { hasWorkbookEncryptionMarker, isOle2Container } from "./file";

export { BudgetReadError };

type SheetCell = { t?: string; v?: unknown; w?: string; f?: string };
type Sheet = {
  "!ref"?: string;
  "!rows"?: Array<{ hidden?: boolean } | null>;
  [address: string]: unknown;
};
type Workbook = {
  SheetNames: string[];
  Sheets: Record<string, Sheet>;
  Workbook?: { Sheets?: Array<{ Hidden?: number }> };
};

export type SheetJs = {
  read: (data: ArrayBuffer | Uint8Array, opts: Record<string, unknown>) => Workbook;
  utils: { decode_range: (ref: string) => { s: { r: number; c: number }; e: { r: number; c: number } } };
};

function extension(fileName: string): string {
  return fileName.toLowerCase().split(".").pop() ?? "";
}

function cellOf(cell: SheetCell | undefined): BudgetCell {
  if (!cell) return {};
  if (cell.t === "e") return { error: cell.w || String(cell.v ?? "#ERROR!"), w: cell.w };
  if (cell.f && (cell.v == null || cell.v === "")) return { uncached: true, w: cell.w };
  if (cell.t === "n" && typeof cell.v === "number") return { n: cell.v, w: cell.w ?? String(cell.v), typed: !cell.f };
  if (cell.v == null && !cell.w) return {};
  return { w: cell.w ?? String(cell.v) };
}

export function gridsFromWorkbook(wb: Workbook, XLSX: SheetJs): BudgetGrid[] {
  return wb.SheetNames.map((name, index) => {
    const sheet = wb.Sheets[name] ?? {};
    const ref = sheet["!ref"];
    const rows: BudgetCell[][] = [];
    if (ref) {
      const range = XLSX.utils.decode_range(ref);
      // Fail before allocating when a sheet declares more rows or columns than allowed.
      if (range.e.r >= MAX_SHEET_ROWS || range.e.c >= MAX_SHEET_COLS) {
        throw new BudgetReadError("size");
      }
      // Pad from row 1 so a grid index is the Excel row minus one, even when !ref starts lower.
      for (let r = 0; r <= range.e.r; r += 1) {
        const line: BudgetCell[] = [];
        if (r >= range.s.r) {
          for (let c = 0; c <= range.e.c; c += 1) {
            line.push(cellOf(sheet[`${col(c)}${r + 1}`] as SheetCell | undefined));
          }
        }
        rows.push(line);
      }
    }
    const hiddenRows = (sheet["!rows"] ?? [])
      .map((meta, row) => (meta?.hidden ? row : -1))
      .filter((row) => row >= 0);
    const hidden = (wb.Workbook?.Sheets?.[index]?.Hidden ?? 0) !== 0;
    return { name, hidden, hiddenRows, rows };
  });
}

function col(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export async function readBudgetBytes(
  bytes: Uint8Array,
  fileName: string,
  load: () => Promise<SheetJs>,
): Promise<BudgetGrid[]> {
  if (bytes.byteLength === 0 || bytes.byteLength > FILE_MAX_BYTES) throw new BudgetReadError("size");
  const ext = extension(fileName);
  if (ext === "csv") return [csvGrid(fileName.replace(/\.[^.]+$/, "") || "csv", bytes)];
  if (ext !== "xlsx" && ext !== "xls") throw new BudgetReadError("format");
  if ((ext === "xlsx" && isOle2Container(bytes)) || hasWorkbookEncryptionMarker(bytes)) {
    throw new BudgetReadError("password");
  }
  const XLSX = await load();
  let wb: Workbook;
  try {
    wb = XLSX.read(bytes, {
      type: "array",
      cellNF: true,
      cellText: true,
      cellDates: false,
      sheetRows: MAX_SHEET_ROWS + 1,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/password|encrypt/i.test(message)) throw new BudgetReadError("password");
    throw new BudgetReadError("format");
  }
  return gridsFromWorkbook(wb, XLSX);
}
