import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { dictionaries } from "@/i18n/dictionaries";
import { PartidaPanelView, type PanelCopy } from "@/components/partida-panel";
import { activityAging } from "@/lib/partida/aging";
import type { PartidaPreview } from "@/lib/partida/preview";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) =>
    createElement("a", { href, ...rest }, children),
}));

function panelT(): PanelCopy {
  const P = dictionaries.es.project;
  const L = dictionaries.es.lifecycle;
  return {
    empty: P.summaryEmpty,
    noEntries: P.summaryNoEntries,
    newRegistro: P.newRegistro,
    openCuaderno: P.openCuaderno,
    editPartida: P.editPartida,
    panelOffline: P.panelOffline,
    panelClose: P.panelClose,
    progress: dictionaries.es.partida.progress,
    save: P.save,
    conclude: L.concludePartida,
    reopen: L.reopenPartida,
    concluded: L.concluded,
    concludedOn: L.concludedOn,
    rename: P.rename,
    move: P.move,
    moveTo: P.moveTo,
    ungrouped: P.ungrouped,
    tagsLabel: P.tagsLabel,
    dueDateLabel: P.dueDateLabel,
    dueLabel: dictionaries.es.pendingWork.dueLabel,
    overdue: dictionaries.es.pendingWork.overdue,
    signatures: dictionaries.es.signatures.title,
    noSignatures: dictionaries.es.signatures.none,
    categories: dictionaries.es.composer.categories,
  };
}

const shell = {
  id: "p1",
  name: "Losa N3",
  progressPct: 40,
  completedAt: null as string | null,
  dueDate: null as string | null,
  tags: [] as string[],
  segmentName: "Cocina",
  segmentClosedAt: null as string | null,
};

const preview: PartidaPreview = {
  id: "p1",
  name: "Losa N3",
  projectId: "obra1",
  segment: { id: "s1", name: "Cocina", closedAt: null },
  progressPct: 40,
  completedAt: null,
  dueDate: null,
  registroCount: 0,
  openRequestCount: 0,
  canEdit: false,
  tags: [],
  registros: [],
  signatures: [],
};

const noop = () => {};

function render(canEdit: boolean, extra?: { completedAt?: string | null; segmentClosedAt?: string | null }): string {
  const completedAt = extra?.completedAt ?? null;
  return renderToStaticMarkup(createElement(PartidaPanelView, {
    shell: { ...shell, completedAt, segmentClosedAt: extra?.segmentClosedAt ?? null },
    preview: { ...preview, completedAt, canEdit },
    canEdit,
    lang: "es",
    t: panelT(),
    formError: null,
    busy: false,
    offline: false,
    segments: [{ id: "s1", name: "Cocina" }],
    onProgress: noop,
    onConclude: noop,
    onReopen: noop,
    onRename: noop,
    onMove: noop,
    onTags: noop,
    onDueDate: noop,
  }) as ReactNode);
}

describe("activityAging", () => {
  const now = Date.parse("2026-10-17T12:00:00.000Z");
  it("marks 7 and 14 days and leaves recent activity alone", () => {
    expect(activityAging(new Date(now - 3 * 24 * 3600_000).toISOString(), now)).toBeNull();
    expect(activityAging(new Date(now - 7 * 24 * 3600_000).toISOString(), now)).toBe("7");
    expect(activityAging(new Date(now - 14 * 24 * 3600_000).toISOString(), now)).toBe("14");
    expect(activityAging(null, now)).toBeNull();
  });
});

describe("PartidaPanelView edit chrome", () => {
  it("leaves the title to the side sheet: shows the bloque, no heading of its own", () => {
    const html = render(false);
    // The sheet's h2 is the partida name; a second one would double every
    // "heading named X" lookup.
    expect(html).toContain("Cocina");
    expect(html).not.toContain("<h2");
  });

  it("hides Editar partida, progress, Concluir and Reabrir when canEdit is false", () => {
    const html = render(false);
    expect(html).toContain("Nuevo registro");
    expect(html).not.toContain("Editar partida");
    expect(html).not.toContain('id="panel-progress-p1"');
    expect(html).not.toContain("Concluir partida");
    expect(html).not.toContain("Reabrir partida");
  });

  it("shows progress and Concluir when canEdit and the partida is open", () => {
    const html = render(true);
    expect(html).toContain("Editar partida");
    expect(html).toContain('id="panel-progress-p1"');
    expect(html).toContain("Concluir partida");
    expect(html).not.toContain("Reabrir partida");
  });

  it("shows no progress input for a concluded partida, and Reabrir when the bloque is open", () => {
    const html = render(true, { completedAt: "2026-10-01T12:00:00.000Z" });
    expect(html).toContain("Concluida · 100%");
    expect(html).not.toContain('id="panel-progress-p1"');
    expect(html).toContain("Reabrir partida");
  });

  it("names who signed, with the localized role, and says when nobody has", () => {
    expect(render(false)).toContain(dictionaries.es.signatures.none);
    const html = renderToStaticMarkup(createElement(PartidaPanelView, {
      shell,
      preview: {
        ...preview,
        signatures: [{ id: "sig1", signerName: "Ana Pérez", signerRole: "SUPERVISOR", signedAt: "2026-05-31T20:30:00.000Z" }],
      },
      canEdit: false,
      lang: "es",
      t: panelT(),
      formError: null,
      busy: false,
      offline: false,
      segments: [],
      onProgress: noop,
      onConclude: noop,
      onReopen: noop,
      onRename: noop,
      onMove: noop,
      onTags: noop,
      onDueDate: noop,
    }));
    expect(html).toContain("Ana Pérez · Supervisor ·");
    expect(html).not.toContain("SUPERVISOR");
  });
});
