import { describe, expect, it } from "vitest";
import { sanitizePdfText } from "@/lib/report/text";
import { pdfText } from "./helpers/pdf-text";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const PDFDocument = require("pdfkit") as typeof import("pdfkit");

// R-22: PDFs print with pdfkit's built-in fonts, which cover WinAnsi (Latin-1
// plus some punctuation). Those characters stay; the rest must not garble.

type FontInternals = {
  _font: {
    font: {
      characterToGlyph(code: number): string;
      widthOfGlyph(glyph: string): number;
      encodeText(text: string): string[];
    };
  };
};

describe("PDF text", () => {
  it("keeps every accent, ñ and punctuation the font has", () => {
    const s = "Año niño Peña MÚSICA pingüino ¿Qué? ¡Sí! Ç à ê ô € “comillas” ‘una’ – — … • · º ª ½ ° ±";
    expect(sanitizePdfText(s)).toBe(s);
  });

  it("composes decomposed accents, as phones and Macs often type them", () => {
    expect(sanitizePdfText("Peña corrección".normalize("NFD"))).toBe("Peña corrección");
  });

  it("turns special spaces and line endings into plain ones and drops control characters", () => {
    expect(sanitizePdfText("a\u202fb\u00a0c\u2009d")).toBe("a b c d");
    expect(sanitizePdfText("a\tb\r\nc\u0000d\u0085e\u00adf\u200bg")).toBe("a b\ncdefg");
  });

  it("spells out what has a plain equivalent", () => {
    expect(sanitizePdfText("ﬁn Ā ① −5 → ≤ ≥ Łódź")).toBe("fin A 1 -5 -> <= >= Lódz");
  });

  it("marks what it cannot draw with one question mark per run", () => {
    expect(sanitizePdfText("ok 👷🏽‍♂️ listo")).toBe("ok ? listo");
    expect(sanitizePdfText("中文 x ✅✅ y")).toBe("? x ? y");
    expect(sanitizePdfText("roto \ud800 aquí")).toBe("roto ? aquí");
    expect(sanitizePdfText("¿está? ❤️")).toBe("¿está? ?");
  });

  it.each(["Helvetica", "Helvetica-Bold", "Helvetica-Oblique"])("only ever hands %s characters it can draw", (name) => {
    const doc = new PDFDocument();
    doc.font(name);
    const font = (doc as unknown as FontInternals)._font.font;
    const bad = new Set<string>();
    for (let code = 0; code <= 0x2ffff; code++) {
      for (const char of sanitizePdfText(String.fromCodePoint(code))) {
        if (char === "\n") continue;
        const glyph = font.characterToGlyph(char.charCodeAt(0));
        const encoded = font.encodeText(char);
        if (glyph === ".notdef" || !(font.widthOfGlyph(glyph) > 0) || encoded.length !== 1 || encoded[0].length !== 2) {
          bad.add(`U+${code.toString(16)} -> U+${char.codePointAt(0)!.toString(16)}`);
        }
      }
    }
    expect([...bad].slice(0, 20)).toEqual([]);
  });

  it("prints the kept characters so they read back as written", async () => {
    const line = "Año: ¿señalización? “Peña” € 5 ½ — fin";
    const doc = new PDFDocument();
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    const done = new Promise((resolve) => doc.on("end", resolve));
    doc.font("Helvetica").text(sanitizePdfText(line));
    doc.end();
    await done;
    expect(await pdfText(Buffer.concat(chunks))).toContain(line);
  });
});
