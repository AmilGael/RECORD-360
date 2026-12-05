import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { dictionaries } from "@/i18n/dictionaries";

/** Every string a dictionary can put on screen, with its key path. */
function strings(value: unknown, at = ""): [string, string][] {
  if (typeof value === "string") return [[at, value]];
  if (value && typeof value === "object") return Object.entries(value).flatMap(([k, v]) => strings(v, at ? `${at}.${k}` : k));
  return [];
}

const src = (file: string) => readFileSync(path.resolve(__dirname, "../src", file), "utf8");

describe("requests use construction words, not software ones", () => {
  it("approves a request instead of integrating it", () => {
    expect(dictionaries.es.changes.integrate).toBe("Aprobar");
    expect(dictionaries.en.changes.integrate).toBe("Approve");
    expect(dictionaries.es.changes.states.INTEGRATED).toBe("Aprobada");
    expect(dictionaries.en.changes.states.INTEGRATED).toBe("Approved");
    for (const lang of ["es", "en"] as const) {
      expect(strings(dictionaries[lang]).filter(([, text]) => /integrad|integrar|integrate/i.test(text))).toEqual([]);
    }
  });

  it("marks the Solicitudes tab with a document, not a git branch", () => {
    expect(src("components/project-tabs.tsx")).toMatch(/solicitudes: ClipboardPlus,/);
  });
});
