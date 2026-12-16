import {
  type BudgetCell,
  type BudgetGrid,
  type ColumnMap,
  type DecimalMark,
  DESCRIPTION_MAX,
  NAME_MAX,
  QUANTITY_ABS_MAX,
  cellText,
  cleanBloqueName,
  colLetter,
  fold,
} from "./cells";
import { detectDecimal, parseQuantityText } from "./quantity";

const CODE_WORDS = new Set(["item", "codigo", "partida", "no", "nº", "n°", "#", "cod"]);
const DESCRIPTION_WORDS = new Set(["descripcion", "concepto", "detalle"]);
const UNIT_WORDS = new Set(["ud", "unidad", "unid", "und", "u", "um", "u.m.", "u.m"]);
const QUANTITY_WORDS = new Set(["cant", "cantidad", "qty"]);
const PRICE_WORDS = /^(p\.?u\.?|precio|costo|sub-?total|subtotal|importe|valor)$/;

const TOTAL_TEXT = /^(sub[\s-]*total|total\b|gastos indirectos|direccion tecnica|gastos administrativos|transporte\b|ley\b|seguros|itbis|iva\b|impuestos|avance\b|solicitud|nota\b|cotizacion)/;
const LEVEL_TEXT = /^(nivel\s+\d+|\d+(?:er|do|to|mo)\s+nivel)$/;

export type RowRole = "item" | "chapter" | "subline" | "label" | "total" | "level" | "error" | "heading";

export type RowWarning =
  | "duplicate-name"
  | "empty-name"
  | "cut-name"
  | "cut-description"
  | "quantity-text"
  | "negative"
  | "zero"
  | "uncached"
  | "range"
  | "error-code"
  | "duplicate-code"
  | "out-of-sequence"
  | "optional";

export type ReviewRow = {
  sheet: string;
  row: number;
  source: string;
  role: RowRole;
  checked: boolean;
  code: string;
  /** This row's own text. The partida name comes from here, never from a continuation. */
  description: string;
  budgetDescription: string;
  name: string;
  unit: string;
  quantity: number | null;
  warnings: RowWarning[];
  bloque: string;
  chapter: string | null;
};

export type OmittedRow = { sheet: string; row: number; reason: "preamble" | "hidden" | "no-header" | "loose-text" | "unrecognized" };

export type SheetParse = {
  name: string;
  hidden: boolean;
  empty: boolean;
  checked: boolean;
  summary: boolean;
  headerRow: number | null;
  mapping: ColumnMap;
  /** Header labels by column, for the manual mapper. */
  headers: string[];
  /** First rows, as text, so a sheet with no header can still be mapped. */
  preview: string[][];
  bloqueName: string;
  rows: ReviewRow[];
  omitted: OmittedRow[];
};

export type WorkbookParse = {
  needsDecimal: boolean;
  decimalSamples: string[];
  /** The mark applied to this result. Null when the file still needs a choice. */
  decimal: DecimalMark | null;
  sheets: SheetParse[];
};

export type SheetOverride = { headerRow: number; mapping: ColumnMap };

const EMPTY_MAP: ColumnMap = { code: null, description: null, unit: null, quantity: null };

function headerRole(label: string): keyof ColumnMap | "price" | null {
  const key = fold(label).replace(/\.+$/, "");
  if (CODE_WORDS.has(key)) return "code";
  if (DESCRIPTION_WORDS.has(key)) return "description";
  if (UNIT_WORDS.has(key) || key === "u.m") return "unit";
  if (QUANTITY_WORDS.has(key)) return "quantity";
  if (PRICE_WORDS.test(key)) return "price";
  return null;
}

export function findHeader(rows: BudgetCell[][]): { row: number; mapping: ColumnMap } | null {
  let best: { row: number; mapping: ColumnMap; score: number } | null = null;
  const limit = Math.min(rows.length, 40);
  for (let row = 0; row < limit; row += 1) {
    const mapping: ColumnMap = { ...EMPTY_MAP };
    let score = 0;
    rows[row]?.forEach((cell, col) => {
      const role = headerRole(cellText(cell));
      if (!role || role === "price" || mapping[role] != null) return;
      mapping[role] = col;
      score += 1;
    });
    if (score >= 3 && (!best || score > best.score)) best = { row, mapping, score };
  }
  return best ? { row: best.row, mapping: best.mapping } : null;
}

function isIntegerCode(code: string): boolean {
  return /^\d+$/.test(code) || /^\d+[.,]0+$/.test(code);
}

function isSingleLetter(code: string): boolean {
  return /^[A-Za-z]$/.test(code);
}

function levelHeading(text: string): string | null {
  const stripped = text.replace(/^\*+\s*/, "").trim();
  if (!LEVEL_TEXT.test(fold(stripped))) return null;
  return stripped;
}

function isTotalText(text: string): boolean {
  return TOTAL_TEXT.test(fold(text));
}

/** A line the author marked as outside the total. It stays visible and starts unchecked. */
function isExcludedLine(text: string): boolean {
  const folded = fold(text);
  return /\bopcional\b/.test(folded) && /\bno sumando\b|\bno incluid/.test(folded);
}

function majorOf(code: string): number | null {
  const match = /^(\d+)/.exec(code);
  return match ? Number(match[1]) : null;
}

function isSummaryName(name: string): boolean {
  const folded = fold(name);
  return folded.startsWith("resumen") || folded.startsWith("sumario") || folded.startsWith("totales");
}

function genericSheetName(name: string): boolean {
  return /^(hoja|sheet)\s*\d+$/.test(fold(name));
}

type Measured = { value: number | null; warnings: RowWarning[] };

function measureQuantity(cell: BudgetCell | undefined, mark: DecimalMark): Measured {
  if (!cell) return { value: null, warnings: [] };
  if (cell.uncached) return { value: null, warnings: ["uncached"] };
  if (cell.error) return { value: null, warnings: ["quantity-text"] };
  if (typeof cell.n === "number" && Number.isFinite(cell.n)) return finishQuantity(cell.n);
  const text = cellText(cell);
  if (!text) return { value: null, warnings: [] };
  const parsed = parseQuantityText(text, mark);
  if (parsed == null) return { value: null, warnings: ["quantity-text"] };
  return finishQuantity(parsed);
}

function finishQuantity(value: number): Measured {
  const warnings: RowWarning[] = [];
  if (value < 0) warnings.push("negative");
  else if (value === 0) warnings.push("zero");
  const rounded = Math.round(value * 1000) / 1000;
  if (Math.abs(rounded) > QUANTITY_ABS_MAX) warnings.push("range");
  return { value: rounded, warnings };
}

function rowHasContent(row: BudgetCell[] | undefined): boolean {
  return (row ?? []).some((cell) => cellText(cell) || typeof cell.n === "number" || cell.error || cell.uncached);
}

function echo(text: string, header: string): boolean {
  if (!text || !header) return false;
  return fold(text).replace(/\.+$/, "") === fold(header).replace(/\.+$/, "");
}

export function parseSheet(
  grid: BudgetGrid,
  mark: DecimalMark,
  override?: SheetOverride,
): SheetParse {
  const found = override ? null : findHeader(grid.rows);
  const headerRow = override ? override.headerRow : found?.row ?? null;
  const mapping = override?.mapping ?? found?.mapping ?? EMPTY_MAP;
  const headers = headerRow == null
    ? []
    : (grid.rows[headerRow] ?? []).map((cell) => cellText(cell));
  const preview = grid.rows.slice(0, 12).map((row) => row.map((cell) => cellText(cell) || (cell.error ?? "")));
  const cleaned = cleanBloqueName(grid.name);
  const base: SheetParse = {
    name: grid.name,
    hidden: Boolean(grid.hidden),
    empty: !grid.rows.some(rowHasContent),
    checked: false,
    summary: false,
    headerRow,
    mapping,
    headers,
    preview,
    bloqueName: cleaned,
    rows: [],
    omitted: [],
  };
  if (base.empty) return base;
  if (headerRow == null || mapping.description == null) {
    grid.rows.forEach((row, index) => {
      if (rowHasContent(row)) base.omitted.push({ sheet: grid.name, row: index + 1, reason: "no-header" });
    });
    return base;
  }

  const headerUnit = mapping.unit == null ? "" : headers[mapping.unit] ?? "";
  const headerQty = mapping.quantity == null ? "" : headers[mapping.quantity] ?? "";
  const analysis = headers.some((label) => {
    const key = fold(label);
    return key === "valor" || key.startsWith("precio por");
  });

  type Draft = {
    row: number;
    role: RowRole;
    checked: boolean;
    code: string;
    description: string;
    unit: string;
    quantity: number | null;
    warnings: RowWarning[];
    /** Description plus any continuation lines. The partida name never uses this. */
    budgetText: string;
  };

  const at = (row: BudgetCell[], col: number | null) => (col == null ? undefined : row[col]);

  const drafts: Draft[] = [];
  let codedItems = false;
  let sawTypedCode = false;
  let sawFormulaCode = false;
  const consider = (row: BudgetCell[]): { code: string; codeError: boolean; kind: "formula" | "typed" | "text"; unit: string; quantity: Measured; description: string } | null => {
    const codeCell = at(row, mapping.code);
    const description = cellText(at(row, mapping.description));
    const kind = codeCell?.typed === true ? "typed" : codeCell?.typed === false ? "formula" : "text";
    if (codeCell?.error) return { code: "", codeError: true, kind, unit: "", quantity: { value: null, warnings: [] }, description };
    let unit = cellText(at(row, mapping.unit));
    const qtyCell = at(row, mapping.quantity);
    const qtyText = cellText(qtyCell);
    // A copied header ("Unidad" / "Cantidad", or "UD" / "Cantidad") is not a real unit or quantity.
    // Both cells have to be the header. A real "Ud" next to a number stays a unit.
    const repeatedHeader = (echo(unit, headerUnit) || UNIT_WORDS.has(fold(unit).replace(/\.+$/, "")))
      && (echo(qtyText, headerQty) || QUANTITY_WORDS.has(fold(qtyText).replace(/\.+$/, "")));
    if (repeatedHeader) unit = "";
    const quantity = repeatedHeader
      ? { value: null, warnings: [] as RowWarning[] }
      : measureQuantity(qtyCell, mark);
    const code = cellText(codeCell);
    return { code, codeError: false, kind, unit, quantity, description };
  };

  for (let index = headerRow + 1; index < grid.rows.length; index += 1) {
    const looked = consider(grid.rows[index] ?? []);
    if (!looked || looked.codeError || isSingleLetter(looked.code) || !looked.code) continue;
    if (looked.kind === "typed") sawTypedCode = true;
    if (looked.kind === "formula") sawFormulaCode = true;
    if (isIntegerCode(looked.code) && !looked.unit && looked.quantity.value == null && !looked.quantity.warnings.includes("quantity-text")) continue;
    if (looked.unit || looked.quantity.value != null) codedItems = true;
  }
  // A hand-typed budget, including every CSV, has no formula codes. One line
  // out of order must not uncheck the rest. The backward rule is only for a
  // sheet that mixes formula codes with typed numbers, like a pasted fragment.
  const mixedCodes = sawTypedCode && sawFormulaCode;

  const levelBefore = grid.rows.slice(0, headerRow).find((row) => levelHeading(cellText(at(row, mapping.description))));
  const earlyLevel = levelBefore ? levelHeading(cellText(at(levelBefore, mapping.description))) : null;

  for (let index = 0; index < headerRow; index += 1) {
    const row = grid.rows[index] ?? [];
    if (!rowHasContent(row)) continue;
    const description = cellText(at(row, mapping.description)) || row.map(cellText).find(Boolean) || "";
    const level = levelHeading(description);
    if (level) {
      drafts.push({ row: index + 1, role: "level", checked: false, code: "", description: level, unit: "", quantity: null, warnings: [], budgetText: level });
    } else {
      base.omitted.push({ sheet: grid.name, row: index + 1, reason: "preamble" });
    }
  }

  let previousItem: Draft | null = null;
  let highestMajor: number | null = null;
  for (let index = headerRow + 1; index < grid.rows.length; index += 1) {
    const row = grid.rows[index] ?? [];
    if (grid.hiddenRows?.includes(index)) {
      if (rowHasContent(row)) base.omitted.push({ sheet: grid.name, row: index + 1, reason: "hidden" });
      continue;
    }
    if (!rowHasContent(row)) continue;
    const looked = consider(row);
    if (!looked) continue;
    const description = looked.description;
    const level = !looked.unit && looked.quantity.value == null && looked.quantity.warnings.length === 0
      ? levelHeading(description) || levelHeading(looked.code)
      : null;
    if (level) {
      previousItem = null;
      drafts.push({ row: index + 1, role: "level", checked: false, code: "", description: level, unit: "", quantity: null, warnings: [], budgetText: level });
      continue;
    }
    if (looked.codeError) {
      if (description) {
        drafts.push({
          row: index + 1, role: "error", checked: false, code: "", description, unit: looked.unit,
          quantity: null, warnings: ["error-code"], budgetText: description,
        });
      } else {
        base.omitted.push({ sheet: grid.name, row: index + 1, reason: "unrecognized" });
      }
      continue;
    }
    const code = looked.code;
    const integer = isIntegerCode(code);
    const letter = isSingleLetter(code);
    const numericQty = looked.quantity.value != null;
    const total = isTotalText(description) && !(code && !letter && (looked.unit || numericQty));
    let role: RowRole | "continuation" | "skip" = "skip";
    if (total) role = "total";
    else if (integer && !looked.unit && !numericQty && !looked.quantity.warnings.includes("quantity-text")) role = description ? "chapter" : "heading";
    else if (code && !letter && (looked.unit || numericQty)) role = "item";
    else if (letter) role = "label";
    else if (!code && description && looked.unit && numericQty) role = codedItems ? "subline" : "item";
    else if (!code && description && !looked.unit && !numericQty && looked.quantity.warnings.length === 0) role = "continuation";
    else if (code && !letter) role = "heading";
    else role = "skip";

    if (role === "continuation") {
      if (previousItem && (previousItem.role === "item" || previousItem.role === "subline")) {
        const extra = description.replace(/^\*+\s*/, "");
        if (!previousItem.warnings.includes("cut-description")) {
          previousItem.budgetText = `${previousItem.budgetText}\n${extra}`;
          if (previousItem.budgetText.length > DESCRIPTION_MAX) previousItem.warnings.push("cut-description");
        }
      } else {
        base.omitted.push({ sheet: grid.name, row: index + 1, reason: "loose-text" });
      }
      continue;
    }
    if (role === "skip") {
      base.omitted.push({ sheet: grid.name, row: index + 1, reason: "unrecognized" });
      continue;
    }
    if (role === "chapter") previousItem = null;
    const major = majorOf(code);
    const excluded = role === "item" && isExcludedLine(description);
    const outOfSequence = mixedCodes && role === "item" && looked.kind === "typed" && major != null && highestMajor != null && major < highestMajor;
    if (major != null && (highestMajor == null || major > highestMajor)) highestMajor = major;
    const warnings = [...looked.quantity.warnings];
    if (excluded) warnings.push("optional");
    if (outOfSequence) warnings.push("out-of-sequence");
    const draft: Draft = {
      row: index + 1,
      role,
      checked: role === "item" && !excluded && !outOfSequence,
      code,
      description,
      unit: looked.unit,
      quantity: looked.quantity.value,
      warnings,
      budgetText: description,
    };
    if (role === "item" || role === "subline") previousItem = draft;
    drafts.push(draft);
  }

  const totalRows = drafts.filter((row) => row.role === "total").length;
  const nonempty = drafts.length + base.omitted.length;
  const summary = isSummaryName(cleaned) || (nonempty > 0 && totalRows > nonempty / 2);
  base.summary = summary;
  base.checked = !base.hidden && !summary && !analysis && headerRow != null;

  const built: ReviewRow[] = drafts.map((draft) => {
    const name = draft.description.replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
    const warnings = [...draft.warnings];
    if ((draft.role === "item" || draft.role === "subline") && !name) warnings.push("empty-name");
    if (draft.description.trim().length > NAME_MAX) warnings.push("cut-name");
    return {
      sheet: grid.name,
      row: draft.row,
      source: `${grid.name}!${colLetter(mapping.description ?? 0)}${draft.row}`,
      role: draft.role,
      checked: draft.checked && !warnings.includes("range"),
      code: draft.code,
      description: draft.description,
      budgetDescription: draft.budgetText.slice(0, DESCRIPTION_MAX),
      name,
      unit: draft.unit,
      quantity: draft.quantity,
      warnings,
      bloque: cleaned,
      chapter: null,
    };
  });

  // Bloque and chapter are easier to assign while walking. Recompute in order.
  let walkBloque = earlyLevel && genericSheetName(grid.name) ? earlyLevel : cleaned;
  let walkChapter: string | null = null;
  for (const row of built) {
    if (row.role === "level") {
      walkBloque = row.description || walkBloque;
      walkChapter = null;
    }
    if (row.role === "chapter") walkChapter = row.description || row.code;
    row.bloque = walkBloque;
    row.chapter = row.role === "item" || row.role === "subline" ? walkChapter : null;
  }
  base.bloqueName = built.find((row) => row.role === "item")?.bloque ?? walkBloque;

  const names = new Map<string, number>();
  const codes = new Map<string, number>();
  for (const row of built) {
    if (row.role !== "item" && row.role !== "subline") continue;
    const nameKey = `${fold(row.bloque)}:${fold(row.name)}`;
    if (row.name) names.set(nameKey, (names.get(nameKey) ?? 0) + 1);
    if (row.code) {
      const codeKey = `${row.sheet}:${row.code}`;
      codes.set(codeKey, (codes.get(codeKey) ?? 0) + 1);
    }
  }
  for (const row of built) {
    if (row.role !== "item" && row.role !== "subline") continue;
    if (row.name && (names.get(`${fold(row.bloque)}:${fold(row.name)}`) ?? 0) > 1) row.warnings.push("duplicate-name");
    if (row.code && (codes.get(`${row.sheet}:${row.code}`) ?? 0) > 1) row.warnings.push("duplicate-code");
  }
  base.rows = built;
  return base;
}

export function quantitySamples(grids: BudgetGrid[], overrides?: Record<string, SheetOverride>): string[] {
  const samples: string[] = [];
  for (const grid of grids) {
    const found = overrides?.[grid.name] ? null : findHeader(grid.rows);
    const mapping = overrides?.[grid.name]?.mapping ?? found?.mapping;
    const headerRow = overrides?.[grid.name]?.headerRow ?? found?.row;
    if (!mapping || mapping.quantity == null || headerRow == null) continue;
    for (let index = headerRow + 1; index < grid.rows.length; index += 1) {
      const cell = grid.rows[index]?.[mapping.quantity];
      if (!cell || typeof cell.n === "number" || cell.uncached || cell.error) continue;
      const text = cellText(cell);
      if (text) samples.push(text);
    }
  }
  return samples;
}

export function parseWorkbook(
  grids: BudgetGrid[],
  options?: { decimal?: DecimalMark; overrides?: Record<string, SheetOverride> },
): WorkbookParse {
  const detected = detectDecimal(quantitySamples(grids, options?.overrides));
  const needsDecimal = detected.mark == null && (detected.ambiguous.length > 0 || Boolean(detected.conflict)) && !options?.decimal;
  const mark = options?.decimal ?? detected.mark ?? "dot";
  return {
    needsDecimal,
    decimalSamples: detected.ambiguous,
    decimal: needsDecimal ? null : mark,
    sheets: grids.map((grid) => parseSheet(grid, mark, options?.overrides?.[grid.name])),
  };
}
