import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { dictionaries } from "@/i18n/dictionaries";

/** Every string a dictionary can put on screen, with its key path. */
function strings(value: unknown, at = ""): [string, string][] {
  if (typeof value === "string") return [[at, value]];
  if (value && typeof value === "object") return Object.entries(value).flatMap(([k, v]) => strings(v, at ? `${at}.${k}` : k));
  return [];
}

const src = path.resolve(__dirname, "../src");
const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f));

describe("app copy carries no em or en dash", () => {
  it.each(["es", "en"] as const)("in the dictionary, landing page aside (%s)", (lang) => {
    const found = strings(dictionaries[lang]).filter(([at, text]) => !at.startsWith("landing.") && /[–—]/.test(text));
    expect(found).toEqual([]);
  });

  it("never stands a bare dash in for a missing value", () => {
    const found = files
      // The PDF sanitizer maps one dash character to another; it is not copy.
      .filter((f) => f !== path.join("lib", "report", "text.ts"))
      .filter((f) => /(["'`])\s*[–—]\s*\1|>\s*[–—]\s*</.test(readFileSync(path.join(src, f), "utf8")));
    expect(found).toEqual([]);
  });

  it("says in words what is missing", () => {
    expect(dictionaries.es.dash.noResident).toBe("Sin residente");
    expect(dictionaries.en.dash.noResident).toBe("No resident");
    expect(dictionaries.es.project.analitica.unnamed).toBe("Sin nombre");
    expect(dictionaries.en.project.analitica.unnamed).toBe("No name");
    expect(dictionaries.es.pendingWork.noText).toBe("Recordatorio sin texto");
    expect(dictionaries.en.pendingWork.noText).toBe("Reminder with no text");
  });
});
