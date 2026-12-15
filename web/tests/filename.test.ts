import { describe, expect, it } from "vitest";
import { sanitizeFileName } from "@/lib/storage/filename";

describe("sanitizeFileName", () => {
  it("keeps the basename only", () => {
    expect(sanitizeFileName("C:\\\\planos\\\\Planta.pdf")).toBe("Planta.pdf");
    expect(sanitizeFileName("/Users/x/Planta Arquitectónica.pdf")).toBe("Planta Arquitectónica.pdf");
  });
  it("normalizes NFC, strips controls, collapses whitespace, caps at 200", () => {
    expect(sanitizeFileName("Planta\u0000  Eléctrica.pdf")).toBe("Planta Eléctrica.pdf");
    expect(sanitizeFileName("  a\n\tb  ")).toBe("a b");
    const long = `${"n".repeat(250)}.pdf`;
    const out = sanitizeFileName(long);
    expect(out).toHaveLength(200);
  });
  it("strips bidi overrides and other Unicode format characters (\\p{Cf})", () => {
    // RLO spoofing: "plano_\u202Efdp.png" would visually render as "plano_gnp.pdf"
    expect(sanitizeFileName("plano_\u202Efdp.png")).toBe("plano_fdp.png");
    expect(sanitizeFileName("a\u202Ab\u202Bc\u202Cd\u202De\u2066f\u2067g\u2068h\u2069.pdf")).toBe("abcdefgh.pdf");
    expect(sanitizeFileName("plan\u200E\u200F\u200B\uFEFF.png")).toBe("plan.png");
    expect(sanitizeFileName("\u202E\u200B\u200F")).toBeNull();
  });
  it("returns null when empty after cleaning", () => {
    expect(sanitizeFileName("")).toBeNull();
    expect(sanitizeFileName("///")).toBeNull();
    expect(sanitizeFileName("   \u0007  ")).toBeNull();
  });
});
