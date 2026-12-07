import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { dictionaries } from "@/i18n/dictionaries";
import {
  PartidaCardGrid, ROW_LAYOUT_THRESHOLD, concludedStartsOpen, groupPartidaCards, type PartidaCardGridT,
} from "@/components/partida-card-grid";
import type { PartidaCard, PartidaCardStatus } from "@/lib/partida/card-model";

const P = dictionaries.es.project;
const t: PartidaCardGridT = {
  recordsOne: P.recordsOne, recordsMany: P.recordsMany, noActivity: P.noActivity,
  statusNotStarted: P.analitica.notStarted, statusInProgress: P.analitica.inProgress, statusConcluded: dictionaries.es.lifecycle.concluded,
  aging7: P.aging7, aging14: P.aging14,
  dueLabel: dictionaries.es.pendingWork.dueLabel, overdue: dictionaries.es.pendingWork.overdue,
  groupNotStarted: P.groupNotStarted, groupConcluded: P.groupConcluded,
};

function card(id: string, status: PartidaCardStatus, extra: Partial<PartidaCard> = {}): PartidaCard {
  return {
    id, name: `Partida ${id}`, blockName: "Cocina", progressPct: status === "concluded" ? 100 : status === "notStarted" ? 0 : 40,
    status, recordCount: status === "notStarted" ? 0 : 2, lastUpdated: status === "notStarted" ? null : "hoy",
    aging: status === "notStarted" ? "noActivity" : "none", due: null, tags: [], ...extra,
  };
}

function render(cards: PartidaCard[], extra: { selectedId?: string; searchActive?: boolean } = {}) {
  return renderToStaticMarkup(createElement(PartidaCardGrid, { cards, onSelect: () => {}, emptyLabel: "nada", t, ...extra }));
}

const mixed = [card("a", "concluded"), card("b", "notStarted"), card("c", "inProgress"), card("d", "inProgress")];

describe("groupPartidaCards", () => {
  it("orders En curso, No iniciadas, Concluidas and keeps incoming order inside a group", () => {
    const groups = groupPartidaCards(mixed);
    expect(groups.map((g) => g.key)).toEqual(["inProgress", "notStarted", "concluded"]);
    expect(groups[0].cards.map((c) => c.id)).toEqual(["c", "d"]);
  });
  it("drops empty groups", () => {
    expect(groupPartidaCards([card("a", "inProgress")]).map((g) => g.key)).toEqual(["inProgress"]);
    expect(groupPartidaCards([])).toEqual([]);
  });
});

describe("concludedStartsOpen", () => {
  const cards = [card("a", "concluded"), card("c", "inProgress")];
  it("is closed by default", () => expect(concludedStartsOpen(cards, undefined, false)).toBe(false));
  it("opens when a search or filter is active", () => expect(concludedStartsOpen(cards, undefined, true)).toBe(true));
  it("opens when ?p= is a concluded partida, not an open one", () => {
    expect(concludedStartsOpen(cards, "a", false)).toBe(true);
    expect(concludedStartsOpen(cards, "c", false)).toBe(false);
  });
});

describe("PartidaCardGrid groups", () => {
  it("renders headings with counts in order, Concluidas as a collapsed details", () => {
    const html = render(mixed);
    const order = ["En curso (2)", "No iniciadas (1)", "Concluidas (1)"].map((x) => html.indexOf(x));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
    expect(html).toMatch(/<details class="partida-group is-concluded"><summary[^>]*>Concluidas \(1\)/);
    expect(html).not.toMatch(/<details[^>]*\sopen/);
  });
  it("starts Concluidas open with a search active or ?p= in it", () => {
    expect(render(mixed, { searchActive: true })).toMatch(/<details[^>]*\sopen/);
    expect(render(mixed, { selectedId: "a" })).toMatch(/<details[^>]*\sopen/);
    expect(render(mixed, { selectedId: "c" })).not.toMatch(/<details[^>]*\sopen/);
  });
  it("renders no empty groups and no details without concluded partidas", () => {
    const html = render([card("c", "inProgress")]);
    expect(html).not.toContain("No iniciadas");
    expect(html).not.toContain("<details");
  });
  it("keeps partidas as buttons with the same aria-label and pressed state", () => {
    const html = render(mixed, { selectedId: "c" });
    expect(html).toContain('aria-label="Partida c · 40%"');
    expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="Partida c/);
    expect(html).toContain('aria-pressed="false"');
  });
});

describe("PartidaCardGrid layout threshold", () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => card(`x${i}`, "inProgress", { due: { date: "1 ene", overdue: true } }));
  it("keeps cards at 12 partidas", () => {
    const html = render(many(ROW_LAYOUT_THRESHOLD));
    expect(html).not.toContain("is-row");
    expect(html).toContain("2 registros");
  });
  it("switches to one-line rows at 13", () => {
    const html = render(many(ROW_LAYOUT_THRESHOLD + 1));
    expect(html).toContain("partida-card is-row");
    expect(html).toContain("partida-grid is-rows");
    expect(html).not.toContain("2 registros");
    expect(html).toContain(dictionaries.es.pendingWork.overdue);
    expect(html).toContain("40%");
  });
});

describe("PartidaCardGrid compact rows keep the aging alarm", () => {
  it("shows the aging text beside the accent edge in rows", () => {
    const old = Array.from({ length: 13 }, (_, i) => card(`o${i}`, "inProgress", { aging: "aging14" }));
    const html = render(old);
    expect(html).toContain("partida-card is-row");
    expect(html).toContain(P.aging14);
  });
});

describe("PartidaCardGrid activity line", () => {
  it("never shows 0 registros or Sin actividad for a partida with no registro", () => {
    const html = render([card("n", "notStarted")]);
    expect(html).not.toContain("0 registros");
    expect(html).not.toContain("Sin actividad");
  });
  it("shows registros and last activity once there is one", () => {
    expect(render([card("c", "inProgress")])).toContain("2 registros");
    expect(render([card("c", "inProgress", { recordCount: 1 })])).toContain("1 registro");
  });
});
