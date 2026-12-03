import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { dictionaries } from "@/i18n/dictionaries";

describe("R-27 landing features block", () => {
  it("removes the repeated features block and keeps the steps and the stats", () => {
    const page = readFileSync(path.resolve(__dirname, "../src/app/page.tsx"), "utf8");
    const css = readFileSync(path.resolve(__dirname, "../src/app/globals.css"), "utf8");
    expect(page).not.toContain("capsTitle");
    expect(page).not.toContain("navCaps");
    expect(page).not.toContain('id="caps"');
    expect(page).not.toContain("lp-cap");
    expect(page).toContain("lp-flow");
    expect(page).toContain("lp-stats");
    expect(css).not.toContain("lp-caps");
    expect(css).not.toContain(".lp-cap");
    expect(dictionaries.es.landing).not.toHaveProperty("caps");
    expect(dictionaries.es.landing).not.toHaveProperty("capsTitle");
    expect(dictionaries.es.landing).not.toHaveProperty("navCaps");
    expect(dictionaries.en.landing).not.toHaveProperty("caps");
    expect(dictionaries.es.landing.flow).toHaveLength(4);
    expect(dictionaries.es.landing.stats).toHaveLength(3);
    expect(dictionaries.en.landing.flow).toHaveLength(4);
    expect(dictionaries.en.landing.stats).toHaveLength(3);
    expect(JSON.stringify(dictionaries.es.landing)).not.toContain("Hecho para el campo");
    expect(JSON.stringify(dictionaries.en.landing)).not.toContain("Built for the field");
  });
});
