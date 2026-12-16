import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { dictionaries } from "@/i18n/dictionaries";

// R-17: an empty state explains itself and offers one action that goes
// somewhere other than the page it is on.

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/app/actions/admin", () => ({}));
vi.mock("@/app/actions/lifecycle", () => ({}));
vi.mock("@/components/project-edit-controls", () => ({ RenameSegmentForm: () => null }));
vi.mock("@/components/delete-segment-button", () => ({ DeleteSegmentButton: () => null }));

const t = dictionaries.es;
const overview = 'href="/app/projects/p1"';
const hrefs = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
const primaries = (html: string) => html.split("btn-accent").length - 1;

async function tree(isAdmin: boolean, closed = false) {
  const { ProjectFileTree } = await import("@/components/project-file-tree");
  const P = t.project;
  return renderToStaticMarkup(createElement(ProjectFileTree, {
    projectId: "p1",
    segments: [],
    ungrouped: [],
    isAdmin,
    filters: { q: "", block: "s1", tags: [], progressMin: null, progressMax: null, openCambios: false, createdFrom: null, createdTo: null, total: 0, hasFilters: false, scopeTotal: 0 },
    facets: { tagCounts: [], selected: { tags: [], progressMin: null, progressMax: null, openCambios: false, createdFrom: "", createdTo: "" }, hasActive: false },
    activeBlock: { id: "s1", name: "Sala", closedAt: closed ? new Date() : null },
    lang: "es",
    nowMs: Date.parse("2020-01-01T15:00:00Z"),
    onSelect: () => {},
    t: {
      ...P, noResults: P.noResults, blockClosedNoCreate: t.lifecycle.blockClosedNoCreate,
      concluded: t.lifecycle.concluded, close: P.panelClose, statusNotStarted: "", statusInProgress: "",
      facetCreatedFrom: "Desde", facetCreatedTo: "Hasta", optional: t.common.optional,
      dueLabel: t.pendingWork.dueLabel, overdue: t.pendingWork.overdue,
    },
  }));
}

describe("a new block with no partidas", () => {
  it("says why, what to do, and offers one Nueva partida button", async () => {
    const html = await tree(true);
    expect(html).toContain("empty-state");
    expect(html).toContain(t.project.emptyBlockTitle);
    expect(html).toContain(t.project.emptyBlockHint);
    expect(html.split(t.project.newPartidaButton).length - 1).toBe(1);
    expect(primaries(html.slice(html.indexOf("empty-state")))).toBe(1);
  });

  it("sends someone who cannot create back to the blocks", async () => {
    const html = await tree(false);
    expect(html).toContain(t.project.emptyBlockViewerHint);
    expect(html).not.toContain(t.project.newPartidaButton);
    expect(html).toContain(t.project.emptyBlockBack);
    expect(html).toContain(overview);
  });

  it("says a closed block takes no new partidas", async () => {
    const html = await tree(true, true);
    expect(html).toContain("empty-state");
    expect(html).toContain(t.lifecycle.blockClosedNoCreate);
    expect(html).toContain(t.project.emptyBlockBack);
    expect(html).not.toContain(t.project.newPartidaButton);
  });

  it("uses the server clock for overdue, not the moment of render", async () => {
    const { ProjectFileTree } = await import("@/components/project-file-tree");
    const P = t.project;
    const html = renderToStaticMarkup(createElement(ProjectFileTree, {
      projectId: "p1",
      segments: [],
      ungrouped: [{ id: "p", name: "Muros", progressPct: 10, dueDate: "2020-01-02", recordCount: 1 }],
      isAdmin: false,
      filters: { q: "", block: "s1", tags: [], progressMin: null, progressMax: null, openCambios: false, createdFrom: null, createdTo: null, total: 1, hasFilters: false, scopeTotal: 1 },
      facets: { tagCounts: [], selected: { tags: [], progressMin: null, progressMax: null, openCambios: false, createdFrom: "", createdTo: "" }, hasActive: false },
      activeBlock: { id: "s1", name: "Sala", closedAt: null },
      lang: "es",
      nowMs: Date.parse("2020-01-01T15:00:00Z"),
      onSelect: () => {},
      t: {
        ...P, noResults: P.noResults, blockClosedNoCreate: t.lifecycle.blockClosedNoCreate,
        concluded: t.lifecycle.concluded, close: P.panelClose, statusNotStarted: "", statusInProgress: "",
        facetCreatedFrom: "Desde", facetCreatedTo: "Hasta", optional: t.common.optional,
        dueLabel: t.pendingWork.dueLabel, overdue: "VENCIDO-MARCA",
      },
    }));
    expect(html).toContain("Muros");
    expect(html).not.toContain("VENCIDO-MARCA");
    expect(html).not.toContain(P.clear);
  });

  it("shows Limpiar only when a filter is active and preserves the current bloque", async () => {
    const { ProjectFileTree } = await import("@/components/project-file-tree");
    const P = t.project;
    const renderTree = (q: string, hasFacet = false) => renderToStaticMarkup(createElement(ProjectFileTree, {
      projectId: "p1",
      segments: [{ id: "s1", name: "Sala", partidas: [{ id: "p", name: "Muros", progressPct: 10, recordCount: 1 }] }],
      ungrouped: [],
      isAdmin: false,
      filters: { q, block: "s1", tags: [], progressMin: hasFacet ? 10 : null, progressMax: null, openCambios: false, createdFrom: null, createdTo: null, total: 1, hasFilters: hasFacet, scopeTotal: 1 },
      facets: { tagCounts: [], selected: { tags: [], progressMin: hasFacet ? 10 : null, progressMax: null, openCambios: false, createdFrom: "", createdTo: "" }, hasActive: hasFacet },
      activeBlock: { id: "s1", name: "Sala", closedAt: null },
      lang: "es",
      nowMs: Date.parse("2020-01-01T15:00:00Z"),
      onSelect: () => {},
      t: {
        ...P, noResults: P.noResults, blockClosedNoCreate: t.lifecycle.blockClosedNoCreate,
        concluded: t.lifecycle.concluded, close: P.panelClose, statusNotStarted: "", statusInProgress: "",
        facetCreatedFrom: "Desde", facetCreatedTo: "Hasta", optional: t.common.optional,
        dueLabel: t.pendingWork.dueLabel, overdue: t.pendingWork.overdue,
      },
    }));

    expect(renderTree("")).not.toContain(`>${P.clear}<`);
    const withQuery = renderTree("Muros");
    expect(withQuery).toContain(`>${P.clear}<`);
    expect(withQuery).toContain('href="/app/projects/p1?block=s1"');
    const withFacet = renderTree("", true);
    expect(withFacet).toContain(`>${P.clear}<`);
    expect(withFacet).toContain('href="/app/projects/p1?block=s1"');
  });
});

describe("overview empty states", () => {
  it("points the files action at a partidas workspace, not at the overview", async () => {
    const { partidasWorkspaceHref } = await import("@/lib/project/tabs");
    expect(partidasWorkspaceHref("p1", [{ id: "a", count: 0 }, { id: "b", count: 2 }], 0)).toBe("/app/projects/p1?block=b");
    expect(partidasWorkspaceHref("p1", [{ id: "a", count: 0 }], 0)).toBe("/app/projects/p1?block=a");
    expect(partidasWorkspaceHref("p1", [{ id: "a", count: 0 }], 3)).toBe("/app/projects/p1?block=__ungrouped");
    expect(partidasWorkspaceHref("p1", [], 0)).toBe("/app/projects/p1?block=__ungrouped");

    const { MediaGalleries } = await import("@/components/media-galleries");
    const html = renderToStaticMarkup(createElement(MediaGalleries, {
      projectId: "p1", tab: "fotos", items: [], page: 1, hasMore: false,
      partidasHref: "/app/projects/p1?block=b",
      t: {
        ...t.project, older: t.pager.older, newer: t.pager.newer, close: t.sheet.close, openOriginal: t.ui.openOriginal,
        download: t.ui.lightboxDownload, zoomIn: t.ui.lightboxZoomIn, zoomOut: t.ui.lightboxZoomOut,
      },
    }));
    expect(hrefs(html.slice(html.indexOf("empty-state")))).toEqual(["/app/projects/p1?block=b"]);
  });

  it.each([[0, "/app/obras"], [2, "/app/projects/p1?block=__ungrouped"]])(
    "gives a viewer of a project with no blocks and %i loose partidas somewhere to go",
    async (ungroupedCount, target) => {
      const { BloqueCards } = await import("@/components/bloque-cards");
      const P = t.project;
      const html = renderToStaticMarkup(createElement(BloqueCards, {
        projectId: "p1", bloques: [], ungroupedCount, canEdit: false, isOwner: false,
        t: { ...P, ...t.lifecycle, close: P.panelClose },
      }));
      const state = html.slice(html.indexOf("empty-state"));
      expect(state).toContain(P.emptyBlocksViewerHint);
      expect(hrefs(state)[0]).toBe(target);
    },
  );
});

describe("a project with no blocks, for an editor", () => {
  it("offers Nuevo bloque as the primary action", async () => {
    const { BloqueCards } = await import("@/components/bloque-cards");
    const P = t.project;
    const html = renderToStaticMarkup(createElement(BloqueCards, {
      projectId: "p1", bloques: [], ungroupedCount: 0, canEdit: true, isOwner: true,
      t: { ...P, ...t.lifecycle, close: P.panelClose },
    }));
    expect(primaries(html)).toBe(1);
    expect(html).toContain(P.newBloque);
  });
});
