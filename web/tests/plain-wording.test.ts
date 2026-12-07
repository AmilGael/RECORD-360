import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { dictionaries } from "@/i18n/dictionaries";

const src = (file: string) => readFileSync(path.resolve(__dirname, "../src", file), "utf8");

describe("requests use construction words, not software ones", () => {
  // "Abierta -> Integrada / Rechazada" is the owner's locked vocabulary.
  it("keeps the locked change request wording", () => {
    expect(dictionaries.es.changes.states.INTEGRATED).toBe("Integrada");
    expect(dictionaries.en.changes.states.INTEGRATED).toBe("Integrated");
  });

  it("marks the Solicitudes tab with a document, not a git branch", () => {
    expect(src("components/project-tabs.tsx")).toMatch(/solicitudes: ClipboardPlus,/);
  });
});
