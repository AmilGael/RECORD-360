import { describe, expect, it } from "vitest";
import type { BudgetCell, BudgetGrid } from "@/lib/budget/cells";
import { csvGrid, csvSeparator, decodeCsv } from "@/lib/budget/csv";
import { inspectBudgetBytes } from "@/lib/budget/file";
import { parseSheet, parseWorkbook } from "@/lib/budget/parse";
import { detectDecimal, parseQuantityText, previewDecimal } from "@/lib/budget/quantity";
import { gridsFromWorkbook, readBudgetBytes } from "@/lib/budget/read";
import { dictionaries } from "@/i18n/dictionaries";

function formula(code: string): BudgetCell {
  return { n: Number(code), w: code, typed: false };
}
function typed(code: string): BudgetCell {
  return { n: Number(code), w: code, typed: true };
}

function row(...cells: Array<BudgetCell | string | number | null>): BudgetCell[] {
  return cells.map((cell) => {
    if (cell == null || cell === "") return {};
    if (typeof cell === "string") return { w: cell };
    if (typeof cell === "number") return { n: cell, w: String(cell) };
    return cell;
  });
}

function sheet(name: string, rows: BudgetCell[][], extra?: Partial<BudgetGrid>): BudgetGrid {
  return { name, rows, ...extra };
}

const header = row("ITEM", "DESCRIPCION", "UD", "CANT");

describe("budget parser", () => {
  it("treats any non-letter code with a unit or a quantity as an item", () => {
    const parsed = parseSheet(sheet("Estructura", [
      header,
      row("1", "Cimentacion", "", ""),
      row("2", "Muro", "m2", 40),
      row("1.1.1", "Zapata", "m3", 1.5),
      row("A-1", "Columna", "ud", 4),
      row("a", "Detalle", "ud", 1),
    ]), "dot");
    const byCode = Object.fromEntries(parsed.rows.map((line) => [line.code || line.role, line.role]));
    expect(byCode["1"]).toBe("chapter");
    expect(parsed.rows.find((line) => line.code === "1")?.checked).toBe(false);
    expect(parsed.rows.find((line) => line.code === "2")?.role).toBe("item");
    expect(parsed.rows.find((line) => line.code === "2")?.checked).toBe(true);
    expect(parsed.rows.find((line) => line.code === "1.1.1")?.checked).toBe(true);
    expect(parsed.rows.find((line) => line.code === "A-1")?.checked).toBe(true);
    expect(parsed.rows.find((line) => line.code === "a")?.role).toBe("label");
    expect(parsed.rows.find((line) => line.code === "a")?.checked).toBe(false);
  });

  it("checks description rows on a sheet that has no codes", () => {
    const parsed = parseSheet(sheet("Lista", [
      row("Concepto", "Unidad", "Cantidad"),
      row("Losa", "m2", 8),
      row("Nota suelta", "", ""),
    ]), "dot");
    const item = parsed.rows.find((line) => line.description === "Losa");
    expect(item?.role).toBe("item");
    expect(item?.checked).toBe(true);
    expect(parsed.checked).toBe(true);
  });

  it("keeps code-less unit rows as sub-lines when the sheet has coded items", () => {
    const parsed = parseSheet(sheet("Bano", [
      header,
      row("2.01", "Acabado", "Pa", 1),
      row("a", "Pieza", "Pa", 1),
      row("", "Tornillo", "Pa", 1),
    ]), "dot");
    expect(parsed.rows.find((line) => line.description === "Tornillo")?.role).toBe("subline");
    expect(parsed.rows.find((line) => line.description === "Tornillo")?.checked).toBe(false);
    expect(parsed.rows.find((line) => line.code === "2.01")?.checked).toBe(true);
  });

  it("reads a displayed code, not the binary float", () => {
    const parsed = parseSheet(sheet("Bano", [
      header,
      row({ n: 2.0199999999999996, w: "2.02" }, "Muro", "m2", { n: 12, w: "12.00" }),
    ]), "dot");
    expect(parsed.rows[0]?.code).toBe("2.02");
    expect(parsed.rows[0]?.quantity).toBe(12);
  });

  it("keeps an integer chapter when the row repeats the column titles", () => {
    const parsed = parseSheet(sheet("Hoja1", [
      row("", "", "", ""),
      row("NIVEL 01", "", "", ""),
      row("Item", "Descripcion", "Cantidad", "Unidad"),
      row({ n: 1, w: "1.0" }, "Preliminares", "Cantidad", "UD"),
      row({ n: 1.01, w: "1.01" }, "Muro", 12, "m2"),
    ]), "dot");
    expect(parsed.rows.find((line) => line.description === "Preliminares")?.role).toBe("chapter");
    expect(parsed.rows.find((line) => line.description === "Muro")?.checked).toBe(true);
    expect(parsed.rows.find((line) => line.description === "Muro")?.bloque).toBe("NIVEL 01");
  });

  it("leaves a sheet unchecked when the synonyms miss the header, then accepts a manual map", () => {
    const grid = sheet("Obra", [
      row("Rubro", "Detalle de obra", "Med", "Metros"),
      row("1.01", "Muro", "m2", "12.5"),
    ]);
    const first = parseWorkbook([grid]);
    expect(first.sheets[0]?.headerRow).toBeNull();
    expect(first.sheets[0]?.checked).toBe(false);
    expect(first.sheets[0]?.omitted).toEqual([
      { sheet: "Obra", row: 1, reason: "no-header" },
      { sheet: "Obra", row: 2, reason: "no-header" },
    ]);
    const mapped = parseSheet(grid, "dot", {
      headerRow: 0,
      mapping: { code: 0, description: 1, unit: 2, quantity: 3 },
    });
    expect(mapped.rows[0]?.role).toBe("item");
    expect(mapped.rows[0]?.quantity).toBe(12.5);
    expect(mapped.rows[0]?.checked).toBe(true);
  });

  it("asks once when every text quantity looks like 1.250, then applies the choice to the file", () => {
    const grid = sheet("Obra", [
      header,
      row("1.01", "Muro", "m2", { w: "1.250" }),
      row("1.02", "Piso", "m2", { w: "2.500" }),
    ]);
    const asked = parseWorkbook([grid]);
    expect(asked.needsDecimal).toBe(true);
    expect(asked.decimalSamples).toContain("1.250");
    expect(previewDecimal("1.250")).toEqual({ dot: 1.25, comma: 1250 });
    expect(parseWorkbook([grid], { decimal: "dot" }).sheets[0]?.rows[0]?.quantity).toBe(1.25);
    expect(parseWorkbook([grid], { decimal: "comma" }).sheets[0]?.rows[1]?.quantity).toBe(2500);
  });

  it("uses a numeric cell as a number and ignores its thousands text", () => {
    const parsed = parseSheet(sheet("Obra", [
      header,
      row("1.01", "Muro", "m2", { n: 1250, w: "1,250.00" }),
      row("1.02", "Piso", "m2", { n: 1.5, w: "1,50" }),
    ]), "comma");
    expect(parsed.rows.map((line) => line.quantity)).toEqual([1250, 1.5]);
  });

  it("decides the decimal mark from a token that is not ambiguous", () => {
    expect(detectDecimal(["1,250.50"]).mark).toBe("dot");
    expect(detectDecimal(["1.250,50"]).mark).toBe("comma");
    expect(detectDecimal(["1,25"]).mark).toBe("comma");
    expect(detectDecimal(["1.250"]).mark).toBeNull();
  });

  it("asks the user when decisive decimal marks conflict instead of defaulting to dot", () => {
    const detected = detectDecimal(["12.50", "12,50"]);
    expect(detected.mark).toBeNull();
    expect(detected.conflict).toBe(true);
    expect(detected.ambiguous).toEqual(expect.arrayContaining(["12.50", "12,50"]));

    const grid = sheet("Obra", [
      header,
      row("1.01", "Muro", "m2", { w: "12.50" }),
      row("1.02", "Piso", "m2", { w: "12,50" }),
    ]);
    const asked = parseWorkbook([grid]);
    expect(asked.needsDecimal).toBe(true);
    expect(asked.decimal).toBeNull();
    expect(asked.decimalSamples).toEqual(expect.arrayContaining(["12.50", "12,50"]));

    const chosenDot = parseWorkbook([grid], { decimal: "dot" });
    expect(chosenDot.needsDecimal).toBe(false);
    expect(chosenDot.sheets[0]?.rows[0]?.quantity).toBe(12.5);
    expect(chosenDot.sheets[0]?.rows[1]?.quantity).toBeNull();
    expect(chosenDot.sheets[0]?.rows[1]?.warnings).toContain("quantity-text");
  });

  it("refuses to strip separators that do not form valid thousands groups", () => {
    expect(parseQuantityText("12,50", "dot")).toBeNull();
    expect(parseQuantityText("0.25", "comma")).toBeNull();
    expect(parseQuantityText("1.234.567", "dot")).toBeNull();
    expect(parseQuantityText("1.234.567", "comma")).toBe(1234567);
    expect(parseQuantityText("1,234,567", "dot")).toBe(1234567);
    expect(parseQuantityText("1,234,567", "comma")).toBeNull();
    expect(parseQuantityText("12,34.56", "dot")).toBeNull();
    expect(parseQuantityText("1234,567", "dot")).toBeNull();
    expect(parseQuantityText("0.250", "comma")).toBeNull();
    expect(parseQuantityText("0.250", "dot")).toBe(0.25);
    expect(parseQuantityText("1,250.50", "dot")).toBe(1250.5);
    expect(parseQuantityText("1.250,50", "comma")).toBe(1250.5);
    expect(parseQuantityText("1.250,50", "dot")).toBeNull();
  });

  it("keeps a row with a broken code and a description, and counts every skipped row", () => {
    const parsed = parseSheet(sheet("Habitacion", [
      header,
      row({ error: "#REF!", w: "#REF!" }, "Muro roto", "m2", 3),
      row("", "", "", "solo un calculo"),
    ]), "dot");
    const broken = parsed.rows.find((line) => line.description === "Muro roto");
    expect(broken?.role).toBe("error");
    expect(broken?.checked).toBe(false);
    expect(broken?.warnings).toContain("error-code");
    expect(parsed.omitted).toEqual([{ sheet: "Habitacion", row: 3, reason: "unrecognized" }]);
  });

  it("appends a continuation to the original description and leaves the name alone", () => {
    const parsed = parseSheet(sheet("Cocina", [
      header,
      row("1.01", "Muro", "m2", 3),
      row("", "* incluye el repello", "", ""),
    ]), "dot");
    const item = parsed.rows[0];
    expect(item?.name).toBe("Muro");
    expect(item?.budgetDescription).toBe("Muro\nincluye el repello");
    expect(parsed.rows).toHaveLength(1);
  });

  it("starts a summary sheet unchecked by its name or because most rows are totals", () => {
    const named = parseSheet(sheet("Sumario general", [
      header,
      row("1.01", "Muro", "m2", 3),
    ]), "dot");
    expect(named.summary).toBe(true);
    expect(named.checked).toBe(false);

    const otherName = parseSheet(sheet("Cierre", [
      header,
      row("1.01", "Muro", "m2", 3),
      row("", "Subtotal", "", 9),
      row("", "ITBIS", "", 1),
      row("", "Total", "", 10),
    ]), "dot");
    expect(otherName.summary).toBe(true);
    expect(otherName.checked).toBe(false);
    expect(otherName.rows.filter((line) => line.role === "total")).toHaveLength(3);
  });

  it("drops the quantity and warns when a formula has no cached value", () => {
    const parsed = parseSheet(sheet("Habitacion", [
      header,
      row("1.01", "Muro", "m2", { uncached: true }),
    ]), "dot");
    expect(parsed.rows[0]?.quantity).toBeNull();
    expect(parsed.rows[0]?.warnings).toContain("uncached");
    expect(parsed.rows[0]?.role).toBe("item");
  });

  it("opens a new bloque at a level heading and warns on duplicate codes", () => {
    const parsed = parseSheet(sheet("2.Nueva Hab.", [
      header,
      row("1.01", "Muro", "m2", 3),
      row("", "2do Nivel", "", ""),
      row("1.01", "Piso", "m2", 4),
    ]), "dot");
    expect(parsed.rows.find((line) => line.description === "Muro")?.bloque).toBe("Nueva Hab");
    expect(parsed.rows.find((line) => line.description === "Piso")?.bloque).toBe("2do Nivel");
    expect(parsed.rows.find((line) => line.description === "Piso")?.warnings).toContain("duplicate-code");
  });

  it("leaves a hidden sheet unchecked and counts a hidden row", () => {
    const parsed = parseSheet(sheet("Notas", [
      header,
      row("1.01", "Muro", "m2", 3),
      row("1.02", "Oculto", "m2", 1),
    ], { hidden: true, hiddenRows: [2] }), "dot");
    expect(parsed.checked).toBe(false);
    expect(parsed.rows.map((line) => line.description)).toEqual(["Muro"]);
    expect(parsed.omitted).toEqual([{ sheet: "Notas", row: 3, reason: "hidden" }]);
  });

  it("warns on text and negative quantities", () => {
    const parsed = parseSheet(sheet("Obra", [
      header,
      row("1.01", "Global", "Pa", { w: "global" }),
      row("1.02", "Ajuste", "m2", -2),
    ]), "dot");
    expect(parsed.rows[0]?.warnings).toContain("quantity-text");
    expect(parsed.rows[0]?.quantity).toBeNull();
    expect(parsed.rows[1]?.warnings).toContain("negative");
    expect(parsed.rows[1]?.quantity).toBe(-2);
  });

  it("tags an item with the chapter above it", () => {
    const parsed = parseSheet(sheet("Obra", [
      header,
      row("1", "Preliminares", "", ""),
      row("1.01", "Muro", "m2", 3),
    ]), "dot");
    expect(parsed.rows.find((line) => line.code === "1.01")?.chapter).toBe("Preliminares");
  });
});

describe("budget csv", () => {
  it("reads a semicolon file and a comma file", () => {
    const semi = "Item;Descripcion;Ud;Cant\n1.01;Muro;m2;1,5\n";
    expect(csvSeparator(semi)).toBe(";");
    const grid = csvGrid("lista", new TextEncoder().encode(semi));
    const parsed = parseWorkbook([grid], { decimal: "comma" });
    expect(parsed.sheets[0]?.rows[0]?.quantity).toBe(1.5);
    expect(parsed.sheets[0]?.rows[0]?.unit).toBe("m2");

    const comma = 'Item,Descripcion,Ud,Cant\n1.01,"Muro, norte",m2,1.5\n';
    expect(csvSeparator(comma)).toBe(",");
    const quoted = parseWorkbook([csvGrid("lista", new TextEncoder().encode(comma))]);
    expect(quoted.sheets[0]?.rows[0]?.description).toBe("Muro, norte");
    expect(quoted.sheets[0]?.rows[0]?.quantity).toBe(1.5);
  });

  it("keeps a real unit that uses the same word as the header", () => {
    const parsed = parseSheet(sheet("Obra", [
      header,
      row("2.02", "Puerta", "Ud", 1),
    ]), "dot");
    expect(parsed.rows[0]?.unit).toBe("Ud");
    expect(parsed.rows[0]?.checked).toBe(true);
  });

  it("leaves a typed-only sheet checked when sections are out of order", () => {
    const parsed = parseSheet(sheet("Obra", [
      header,
      row(typed("4.02"), "Muro", "m2", 4),
      row(typed("2.10"), "Losa", "m3", 3),
      row(typed("2.11"), "Losa central", "m3", 1),
      row(typed("5.01"), "Techo", "m2", 2),
    ]), "dot");
    expect(parsed.rows.filter((line) => line.role === "item").every((line) => line.checked)).toBe(true);
    expect(parsed.rows.some((line) => line.warnings.includes("out-of-sequence"))).toBe(false);
  });

  it("flags only the pasted lines on a mixed sheet, then checks the line that continues", () => {
    const parsed = parseSheet(sheet("Obra", [
      header,
      row(formula("4.02"), "Muro", "m2", 4),
      row(formula("4.03"), "Partida opcional - no sumando", "m2", 1),
      row(typed("2.10"), "Losa", "m3", 3),
      row(typed("2.11"), "Losa central", "m3", 1),
      row(formula("4.04"), "Sigue", "m2", 1),
    ]), "dot");
    const optional = parsed.rows.find((line) => line.code === "4.03");
    expect(optional?.checked).toBe(false);
    expect(optional?.warnings).toContain("optional");
    expect(parsed.rows.find((line) => line.code === "2.10")?.checked).toBe(false);
    expect(parsed.rows.find((line) => line.code === "2.10")?.warnings).toContain("out-of-sequence");
    expect(parsed.rows.find((line) => line.code === "2.11")?.checked).toBe(false);
    expect(parsed.rows.find((line) => line.code === "2.11")?.warnings).toContain("out-of-sequence");
    expect(parsed.rows.find((line) => line.code === "4.04")?.checked).toBe(true);
    expect(parsed.rows.find((line) => line.code === "4.04")?.warnings).not.toContain("out-of-sequence");
    expect(parsed.rows.find((line) => line.code === "4.02")?.checked).toBe(true);
  });

  it("checks the higher codes that follow one backward line", () => {
    const parsed = parseSheet(sheet("Obra", [
      header,
      row(formula("4.02"), "Muro", "m2", 4),
      row(typed("2.01"), "Losa", "m3", 1),
      row(typed("5.01"), "Techo", "m2", 2),
      row(formula("6.01"), "Cubierta", "m2", 1),
    ]), "dot");
    expect(parsed.rows.find((line) => line.code === "2.01")?.checked).toBe(false);
    expect(parsed.rows.find((line) => line.code === "5.01")?.checked).toBe(true);
    expect(parsed.rows.find((line) => line.code === "6.01")?.checked).toBe(true);
  });

  it("shows why a line starts unchecked, in both languages", () => {
    const parsed = parseSheet(sheet("Obra", [
      header,
      row(formula("4.02"), "Muro", "m2", 4),
      row(formula("4.03"), "Partida opcional - no sumando", "m2", 1),
      row(typed("2.10"), "Losa", "m3", 1),
    ]), "dot");
    const keys = parsed.rows.flatMap((line) => line.warnings);
    expect(keys).toContain("optional");
    expect(keys).toContain("out-of-sequence");
    expect(dictionaries.es.budget.warnings.optional).toBe("Marcada como opcional, fuera del total");
    expect(dictionaries.es.budget.warnings["out-of-sequence"]).toBe("Fuera de la secuencia de códigos");
    expect(dictionaries.en.budget.warnings.optional).toBe("Marked optional, left out of the total");
    expect(dictionaries.en.budget.warnings["out-of-sequence"]).toBe("Outside the code sequence");
  });

  it("does not treat an empty number as a chapter", () => {
    const parsed = parseSheet(sheet("Obra", [
      header,
      row({ n: 5, w: "5.0", typed: true }, "", "", ""),
    ]), "dot");
    expect(parsed.rows[0]?.role).toBe("heading");
    expect(parsed.rows[0]?.checked).toBe(false);
  });

  it("reads Windows-1252 when the bytes are not UTF-8", () => {
    const bytes = Uint8Array.from([
      ..."Item,Descripci".split("").map((char) => char.charCodeAt(0)),
      0xf3,
      ..."n,Ud,Cant\n1.01,Muro,m2,2\n".split("").map((char) => char.charCodeAt(0)),
    ]);
    expect(decodeCsv(bytes)).toContain("Descripción");
    const parsed = parseWorkbook([csvGrid("lista", bytes)]);
    expect(parsed.sheets[0]?.rows[0]?.description).toBe("Muro");
  });
});

describe("budget workbook reader", () => {
  it("reads an xlsx, including a hidden sheet, through SheetJS", async () => {
    const XLSX = await import("xlsx");
    const book = XLSX.utils.book_new();
    const visible = XLSX.utils.aoa_to_sheet([
      ["ITEM", "DESCRIPCION", "UD", "CANT"],
      [1.01, "Muro", "m2", 12.5],
    ]);
    const hidden = XLSX.utils.aoa_to_sheet([
      ["ITEM", "DESCRIPCION", "UD", "CANT"],
      [2, "Piso", "m2", 4],
    ]);
    XLSX.utils.book_append_sheet(book, visible, "Obra");
    XLSX.utils.book_append_sheet(book, hidden, "Oculta");
    book.Workbook = { Sheets: [{ Hidden: 0 }, { Hidden: 1 }] };
    const bytes = XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
    const grids = await readBudgetBytes(new Uint8Array(bytes), "obra.xlsx", async () => XLSX as never);
    expect(grids.map((grid) => grid.name)).toEqual(["Obra", "Oculta"]);
    expect(grids[1]?.hidden).toBe(true);
    const parsed = parseWorkbook(grids);
    expect(parsed.needsDecimal).toBe(false);
    expect(parsed.sheets[0]?.checked).toBe(true);
    expect(parsed.sheets[0]?.rows[0]?.code).toBe("1.01");
    expect(parsed.sheets[0]?.rows[0]?.quantity).toBe(12.5);
    expect(parsed.sheets[1]?.checked).toBe(false);
  });

  it("rejects a password-protected workbook and an unknown extension", async () => {
    const zip = new TextEncoder().encode("PK\u0003\u0004EncryptionInfo");
    await expect(readBudgetBytes(zip, "obra.xlsx", async () => {
      throw new Error("should not parse");
    })).rejects.toMatchObject({ code: "password" });
    const tiny = new TextEncoder().encode("hola");
    await expect(readBudgetBytes(tiny, "obra.pdf", async () => {
      throw new Error("should not parse");
    })).rejects.toMatchObject({ code: "format" });
  });

  it("detects OLE2 encrypted xlsx and UTF-16LE EncryptionInfo, and does not flag CSV text", async () => {
    const ole2 = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00]);
    const xlsxMime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    const xlsMime = "application/vnd.ms-excel";
    expect(inspectBudgetBytes(ole2, xlsxMime)).toBe("password");
    await expect(readBudgetBytes(ole2, "locked.xlsx", async () => {
      throw new Error("should not parse");
    })).rejects.toMatchObject({ code: "password" });

    // UTF-16LE "EncryptionInfo" inside an OLE2 container (how Excel stores encrypted OOXML directory entries)
    const utf16Marker = new Uint8Array("EncryptionInfo".split("").flatMap((ch) => [ch.charCodeAt(0), 0]));
    const ole2Utf16 = new Uint8Array([...ole2, ...utf16Marker]);
    expect(inspectBudgetBytes(ole2Utf16, xlsMime)).toBe("password");
    await expect(readBudgetBytes(ole2Utf16, "locked.xls", async () => {
      throw new Error("should not parse");
    })).rejects.toMatchObject({ code: "password" });

    // Plain CSV containing the word "EncryptionInfo" must NOT be flagged as password-protected.
    const csvBytes = new TextEncoder().encode("Item,Descripcion,Ud,Cant\n1.01,EncryptionInfo module,m2,5\n");
    expect(inspectBudgetBytes(csvBytes, "text/csv")).toBe("ok");
    const grids = await readBudgetBytes(csvBytes, "notes.csv", async () => {
      throw new Error("should not load SheetJS for csv");
    });
    expect(grids[0]?.rows[1]?.[1]?.w).toBe("EncryptionInfo module");
  });

  it("caps Excel and CSV rows (5000) and columns (100) with size error without allocating huge ranges", async () => {
    const XLSX = await import("xlsx");
    // Malicious declared range A1:XFD1048576 must fail immediately with size error.
    expect(() => gridsFromWorkbook({
      SheetNames: ["Bomb"],
      Sheets: { Bomb: { "!ref": "A1:XFD1048576" } },
    }, XLSX as never)).toThrow(/size/);

    // 101 columns fails with size error.
    expect(() => gridsFromWorkbook({
      SheetNames: ["Wide"],
      Sheets: { Wide: { "!ref": "A1:CW2" } },
    }, XLSX as never)).toThrow(/size/);

    // 5001 rows fails with size error, and readBudgetBytes passes sheetRows cap.
    let capturedOpts: Record<string, unknown> | null = null;
    await expect(readBudgetBytes(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), "huge.xlsx", async () => ({
      read: (_data, opts) => {
        capturedOpts = opts;
        return { SheetNames: ["Tall"], Sheets: { Tall: { "!ref": "A1:D5001" } } };
      },
      utils: XLSX.utils,
    }))).rejects.toMatchObject({ code: "size" });
    expect(capturedOpts).toMatchObject({ sheetRows: 5001 });

    // CSV over 5000 rows fails with size error.
    const tallCsv = new TextEncoder().encode("a,b\n".repeat(5001));
    await expect(readBudgetBytes(tallCsv, "tall.csv", async () => XLSX as never)).rejects.toMatchObject({ code: "size" });

    // CSV over 100 columns fails with size error.
    const wideCsv = new TextEncoder().encode(`${Array.from({ length: 101 }, (_, i) => `c${i}`).join(",")}\n`);
    await expect(readBudgetBytes(wideCsv, "wide.csv", async () => XLSX as never)).rejects.toMatchObject({ code: "size" });
  });
});
