import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { dictionaries } from "@/i18n/dictionaries";

describe("R-26 landing hero demo", () => {
  it("localizes the sample date, place and seal in Spanish and English", () => {
    expect(dictionaries.es.landing.rec.whenVal).toBe("31 may 2026 · 4:42 a. m.");
    expect(dictionaries.en.landing.rec.whenVal).toBe("May 31, 2026 · 4:42 AM");
    expect(dictionaries.es.landing.rec.gpsVal).toBe("18.4861°N · 69.9312°O");
    expect(dictionaries.en.landing.rec.gpsVal).toBe("18.4861°N · 69.9312°W");
    expect(dictionaries.es.landing.rec.sealVerified).toBe("Sello verificado");
    expect(dictionaries.en.landing.rec.sealVerified).toBe("Seal verified");
    expect(dictionaries.es.landing.rec.hash).toBe("0x7f3a9c…e91c");
    expect(dictionaries.en.landing.rec.hash).toBe(dictionaries.es.landing.rec.hash);
  });

  it("does not print the dev timestamp or the hash as plate text", () => {
    const page = readFileSync(path.resolve(__dirname, "../src/app/page.tsx"), "utf8");
    expect(page).not.toContain("2026-05-31T08:42:17Z");
    expect(page).not.toContain("0x7f3a9c");
    expect(page).toContain("sealVerified");
    const chip = readFileSync(path.resolve(__dirname, "../src/components/seal-chip.tsx"), "utf8");
    expect(chip).toContain('type="button"');
    expect(chip).toContain("aria-expanded");
    expect(chip).not.toContain(":hover");
  });
});
