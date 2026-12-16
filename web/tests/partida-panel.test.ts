import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { dictionaries } from "@/i18n/dictionaries";
import { PanelMoreItems, PartidaPanelView, type PanelCopy } from "@/components/partida-panel";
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
    sign: dictionaries.es.signatures.sign,
    moreActions: dictionaries.es.project.moreActions,
    categories: dictionaries.es.composer.categories,
    progressEntry: dictionaries.es.record.progressEntry,
    history: {
      title: dictionaries.es.project.analitica.progressTitle,
      empty: dictionaries.es.project.analitica.progressEmpty,
      since: dictionaries.es.project.analitica.progressSince,
      paceDay: dictionaries.es.project.analitica.paceDay,
      paceWeek: dictionaries.es.project.analitica.paceWeek,
      lastChange: dictionaries.es.project.analitica.lastChange,
      lastChangeOne: dictionaries.es.project.analitica.lastChangeOne,
      lastChangeToday: dictionaries.es.project.analitica.lastChangeToday,
      viewData: dictionaries.es.ui.viewDataTable,
      day: dictionaries.es.project.analitica.paceDayColumn,
      percent: dictionaries.es.project.analitica.pacePercent,
      concluded: dictionaries.es.project.analitica.concludedState,
      paceNone: dictionaries.es.project.analitica.paceNone,
    },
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
  progress: { points: [], pace: null, lastChange: null, since: null },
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

function items(extra: { concluded?: boolean; segmentClosed?: boolean; dueDate?: string | null } = {}) {
  return renderToStaticMarkup(createElement(PanelMoreItems, {
    partidaId: "p1", name: "Losa N3", concluded: extra.concluded ?? false, segmentClosed: extra.segmentClosed ?? false,
    dueDate: extra.dueDate ?? null, tags: [], segmentId: "s1", lang: "es", t: panelT(), busy: false,
    segments: [{ id: "s1", name: "Cocina" }],
    onConclude: noop, onReopen: noop, onRename: noop, onMove: noop, onTags: noop, onDueDate: noop,
  }));
}

describe("PanelMoreItems (the open Más acciones menu)", () => {
  it("offers Concluir and Editar on an open partida, not Reabrir", () => {
    const html = items();
    expect(html).toContain("Concluir partida");
    expect(html).toContain("Editar partida");
    expect(html).not.toContain("Reabrir partida");
  });
  it("offers Reabrir and Editar on a concluded partida, not Concluir", () => {
    const html = items({ concluded: true });
    expect(html).toContain("Reabrir partida");
    expect(html).toContain("Editar partida");
    expect(html).not.toContain("Concluir partida");
  });
  it("hides Reabrir when the bloque is closed", () => {
    expect(items({ concluded: true, segmentClosed: true })).not.toContain("Reabrir partida");
  });
  it("carries the rename, due date, bloque and tags editors", () => {
    const html = items({ dueDate: "2026-12-01" });
    expect(html).toContain('name="dueDate"');
    expect(html).toContain(dictionaries.es.project.dueDateLabel);
    expect(html).toContain('name="name"');
    expect(html).toContain('name="segmentId"');
    expect(html).toContain('name="tags"');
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

  it("hides the menu and progress when canEdit is false", () => {
    const html = render(false);
    expect(html).toContain("Nuevo registro");
    expect(html).not.toContain("Más acciones");
    expect(html).not.toContain('id="panel-progress-p1"');
  });

  it("keeps Concluir, Reabrir and Editar inside the closed Más acciones menu", () => {
    for (const html of [render(true), render(true, { completedAt: "2026-10-01T12:00:00.000Z" })]) {
      expect(html).toContain('aria-label="Más acciones"');
      expect(html).toContain('aria-expanded="false"');
      expect(html).not.toContain("Concluir partida");
      expect(html).not.toContain("Reabrir partida");
      expect(html).not.toContain("Editar partida");
      expect(html).toContain("Nuevo registro");
      expect(html).toContain("Abrir cuaderno");
    }
  });

  it("shows the progress control for an open partida", () => {
    expect(render(true)).toContain('id="panel-progress-p1"');
  });

  it("keys the progress input by restored progressPct so reopening does not stay stuck at 99", () => {
    const findInput = (node: ReactNode): { key: string | null; defaultValue: unknown } | null => {
      if (!node || typeof node !== "object") return null;
      if (Array.isArray(node)) {
        for (const child of node) {
          const found = findInput(child);
          if (found) return found;
        }
        return null;
      }
      if ("type" in node && "props" in node) {
        const el = node as { type: unknown; key: string | null; props: Record<string, unknown> };
        if (el.type === "input" && el.props.id === "panel-progress-p1") {
          return { key: el.key, defaultValue: el.props.defaultValue };
        }
        return findInput(el.props.children as ReactNode);
      }
      return null;
    };
    const make = (progressPct: number) => PartidaPanelView({
      shell: { ...shell, progressPct, completedAt: null },
      preview: { ...preview, progressPct, completedAt: null, canEdit: true },
      canEdit: true,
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
    });

    const optimistic = findInput(make(100));
    const restored = findInput(make(40));
    expect(optimistic).toEqual({ key: "progress-p1-99", defaultValue: 99 });
    expect(restored).toEqual({ key: "progress-p1-40", defaultValue: 40 });
    expect(restored?.key).not.toBe(optimistic?.key);
  });

  it("shows the concluded state and date, and no progress input, for a concluded partida", () => {
    const html = render(true, { completedAt: "2026-10-01T12:00:00.000Z" });
    expect(html).toContain("Concluida · 100%");
    expect(html).toContain(dictionaries.es.lifecycle.concludedOn);
    expect(html).not.toContain('id="panel-progress-p1"');
  });

  it("shows the concluded state to a reader who cannot edit", () => {
    expect(render(false, { completedAt: "2026-10-01T12:00:00.000Z" })).toContain("Concluida · 100%");
  });

  it("hides Firmas on an open, unsigned partida", () => {
    const html = render(false);
    expect(html).not.toContain("panel-signatures");
    expect(html).not.toContain(dictionaries.es.signatures.none);
  });

  it("shows Firmas with a prominent Firmar link on a concluded, unsigned partida", () => {
    const html = render(false, { completedAt: "2026-10-01T12:00:00.000Z" });
    expect(html).toContain("panel-signatures");
    expect(html).toContain(dictionaries.es.signatures.none);
    expect(html).toContain('href="/app/partidas/p1#firma"');
    expect(html).toContain("btn btn-accent partida-detail-action");
  });

  it("still offers Firmar when the only signature predates the latest conclusion (reopened, reconcluded)", () => {
    const html = renderToStaticMarkup(createElement(PartidaPanelView, {
      shell: { ...shell, completedAt: "2026-10-10T12:00:00.000Z" },
      preview: {
        ...preview, completedAt: "2026-10-10T12:00:00.000Z",
        signatures: [{ id: "old", signerName: "Ana Pérez", signerRole: "SUPERVISOR", signedAt: "2026-10-01T12:00:00.000Z" }],
      },
      canEdit: false, lang: "es", t: panelT(), formError: null, busy: false, offline: false, segments: [],
      onProgress: noop, onConclude: noop, onReopen: noop, onRename: noop, onMove: noop, onTags: noop, onDueDate: noop,
    }));
    expect(html).toContain("Ana Pérez");
    expect(html).not.toContain(dictionaries.es.signatures.none);
    expect(html).toContain('href="/app/partidas/p1#firma"');
  });

  it("drops Firmar once a signature is made at or after the conclusion", () => {
    const html = renderToStaticMarkup(createElement(PartidaPanelView, {
      shell: { ...shell, completedAt: "2026-10-10T12:00:00.000Z" },
      preview: {
        ...preview, completedAt: "2026-10-10T12:00:00.000Z",
        signatures: [{ id: "new", signerName: "Ana Pérez", signerRole: "SUPERVISOR", signedAt: "2026-10-10T12:00:00.000Z" }],
      },
      canEdit: false, lang: "es", t: panelT(), formError: null, busy: false, offline: false, segments: [],
      onProgress: noop, onConclude: noop, onReopen: noop, onRename: noop, onMove: noop, onTags: noop, onDueDate: noop,
    }));
    expect(html).not.toContain("#firma");
  });

  it("shows Firmas on an open partida that already has a signature, without the Firmar link", () => {
    const html = renderToStaticMarkup(createElement(PartidaPanelView, {
      shell,
      preview: { ...preview, signatures: [{ id: "sig1", signerName: "Ana Pérez", signerRole: "SUPERVISOR", signedAt: "2026-05-31T20:30:00.000Z" }] },
      canEdit: false, lang: "es", t: panelT(), formError: null, busy: false, offline: false, segments: [],
      onProgress: noop, onConclude: noop, onReopen: noop, onRename: noop, onMove: noop, onTags: noop, onDueDate: noop,
    }));
    expect(html).toContain("panel-signatures");
    expect(html).not.toContain("#firma");
  });

  it("names who signed, with the localized role, and says when nobody has", () => {
    expect(render(false, { completedAt: "2026-10-01T12:00:00.000Z" })).toContain(dictionaries.es.signatures.none);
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
