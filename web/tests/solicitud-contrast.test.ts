import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// R-15: small accent text uses --accent-text. --accent-deep is the fill color
// and is too faint for text this size, above all on dark paper.

const css = readFileSync(new URL("../src/app/app/raphel-app.css", import.meta.url), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "");

function colorOf(selector: string): string | undefined {
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectors.split(",").map((s) => s.trim()).includes(selector)) continue;
    const color = /(?:^|;)\s*color:\s*([^;]+)/.exec(body);
    if (color) return color[1].trim();
  }
  return undefined;
}

describe("solicitud small text", () => {
  it.each([".raphel-app .cr-required", ".raphel-app .cr-links a", ".raphel-app .cr-detail a.chip"])(
    "%s uses the text accent",
    (selector) => {
      expect(colorOf(selector)).toBe("var(--accent-text)");
    },
  );
});
