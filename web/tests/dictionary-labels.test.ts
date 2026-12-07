import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { dictionaries } from "@/i18n/dictionaries";

describe("portfolio health phase labels (architect round 2)", () => {
  it("names the color bands as construction phases in Spanish", () => {
    expect(dictionaries.es.dash.analyticsRed).toBe("Fase de Definición");
    expect(dictionaries.es.dash.analyticsYellow).toBe("Fase de Avance");
    expect(dictionaries.es.dash.analyticsGreen).toBe("Fase de Terminación");
  });
  it("names the color bands as phases in English", () => {
    expect(dictionaries.en.dash.analyticsRed).toBe("Definition phase");
    expect(dictionaries.en.dash.analyticsYellow).toBe("Progress phase");
    expect(dictionaries.en.dash.analyticsGreen).toBe("Completion phase");
  });
});

describe("role descriptions include scope and synonyms", () => {
  it("every role description is substantive (scope + synonyms) in both locales", () => {
    for (const lang of ["es", "en"] as const) {
      for (const role of ["ADMIN", "MANAGER", "SUPERVISOR", "RESIDENT"] as const) {
        const desc = dictionaries[lang].admin.roleDescs[role];
        expect(desc.length).toBeGreaterThan(80);
        expect(desc).toMatch(/\(/); // has the synonyms parenthetical
      }
    }
  });
});

describe("block navigation labels", () => {
  const panel = readFileSync(path.resolve(__dirname, "../src/components/bloque-spaces-panel.tsx"), "utf8");

  it("names the log jump in English as Log, not cuaderno", () => {
    expect(dictionaries.es.project.jumpCuaderno).toBe("Ir al cuaderno");
    expect(dictionaries.en.project.jumpCuaderno).toBe("Jump to the log");
  });

  it("does not hardcode the spaces and blocks nav in Spanish", () => {
    expect(panel).not.toMatch(/aria-label="Espacios"/);
    expect(panel).not.toMatch(/aria-label="Bloques"/);
    expect(panel).toContain("aria-label={t.spacesNav}");
    expect(panel).toContain("aria-label={t.blocksNav}");
    expect(dictionaries.es.project.spacesNav).toBe("Espacios");
    expect(dictionaries.en.project.spacesNav).toBe("Spaces");
    expect(dictionaries.en.project.bloquesTitle).toBe("Blocks");
  });
});

describe("R-22 one English term per concept", () => {
  const panel = readFileSync(path.resolve(__dirname, "../src/components/bloque-spaces-panel.tsx"), "utf8");
  const card = readFileSync(path.resolve(__dirname, "../src/components/record-card.tsx"), "utf8");

  it("uses work item, log, and entry in the English app copy", () => {
    const en = dictionaries.en;
    const es = dictionaries.es;
    expect(en.project.newRegistro).toBe("New entry");
    expect(en.project.openCuaderno).toBe("Open log");
    expect(en.project.editPartida).toBe("Edit work item");
    expect(en.project.recordsOne).toBe("1 entry");
    expect(en.project.recordsMany).toBe("{count} entries");
    expect(en.project.panelOffline).toBe("No connection. Open the log when signal returns.");
    expect(en.signatures.boundTo).toBe("Log state");
    expect(en.signatures.emptyLedger).toBe("Empty log");
    expect(en.pendingWork.emptyHint).toBe("Open a request on a site, or put a reminder on an entry, and it will show up here.");
    expect(es.project.newRegistro).toBe("Nuevo registro");
    expect(es.project.openCuaderno).toBe("Abrir cuaderno");
    expect(es.project.editPartida).toBe("Editar partida");
    expect(es.signatures.boundTo).toBe("Estado del Cuaderno");
    expect(es.signatures.emptyLedger).toBe("Cuaderno vacío");
    // Left for the R-22 question: the PDF button and the landing glossary.
    // The features block that held "Immutable record" is gone (R-27). The
    // remaining marketing copy still says "site" and "Record".
    expect(en.exports.partidaPdf).toBe("Export Progress Record");
    expect(en.landing.heroAccent).toBe("site");
    expect(en.landing.flow[0].t).toBe("Record");
  });

  it("sends the block-space labels and entry fallbacks through both dictionaries", () => {
    expect(dictionaries.es.project.spaceLog).toBe("Cuaderno");
    expect(dictionaries.en.project.spaceLog).toBe("Log");
    expect(dictionaries.es.project.spaceRequests).toBe("Solicitudes");
    expect(dictionaries.en.project.spaceRequests).toBe("Requests");
    expect(dictionaries.es.project.spaceReminders).toBe("Recordatorios");
    expect(dictionaries.en.project.spaceReminders).toBe("Reminders");
    expect(dictionaries.es.project.notesEmptyBlock).toBe("Sin registros en este bloque.");
    expect(dictionaries.en.project.notesEmptyBlock).toBe("No entries in this block.");
    expect(dictionaries.es.project.entryNoText).toBe("Registro sin texto");
    expect(dictionaries.en.project.entryNoText).toBe("Entry without text");
    expect(dictionaries.es.project.remindersNoneDue).toBe("Sin recordatorios vencidos o próximos.");
    expect(dictionaries.en.project.remindersNoneDue).toBe("No overdue or upcoming reminders.");
    expect(dictionaries.es.project.mediaNone).toBe("Sin archivos.");
    expect(dictionaries.en.project.mediaNone).toBe("No files.");
    expect(dictionaries.es.project.spaceTrail).toBe("Obra / Bloque");
    expect(dictionaries.en.project.spaceTrail).toBe("Site / Block");
    expect(dictionaries.es.record.categoryFallback).toBe("REGISTRO");
    expect(dictionaries.en.record.categoryFallback).toBe("ENTRY");
    expect(dictionaries.es.record.replyFallback).toBe("Registro");
    expect(dictionaries.en.record.replyFallback).toBe("Entry");
    expect(panel).not.toMatch(/label:\s*"Cuaderno"/);
    expect(panel).not.toContain("Sin registros en este bloque.");
    expect(panel).not.toContain("Registro sin texto");
    expect(panel).not.toContain("Sin recordatorios vencidos");
    expect(panel).not.toContain("Sin archivos.");
    expect(panel).not.toContain("Obra / Bloque");
    expect(card).not.toContain('"REGISTRO"');
    expect(card).not.toContain('?? "Registro"');
  });
});

describe("per-space upload labels", () => {
  it("has an upload label for every DocumentKind in both locales", () => {
    const kinds = ["PLANO", "DOCUMENTO", "LEVANTAMIENTO", "IDEA", "MINUTA", "PLANO_ACTUALIZADO"] as const;
    for (const lang of ["es", "en"] as const) {
      for (const k of kinds) {
        expect(dictionaries[lang].planos.uploadByKind[k]).toBeTruthy();
      }
    }
    expect(dictionaries.es.planos.uploadByKind.LEVANTAMIENTO).toBe("Subir levantamiento");
  });
});
