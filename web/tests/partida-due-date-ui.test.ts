import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { dictionaries, type Lang } from "@/i18n/dictionaries";
import { PanelMoreItems, PartidaPanelView, type PanelCopy } from "@/components/partida-panel";
import { PartidaCardGrid } from "@/components/partida-card-grid";
import { partidaCardModel } from "@/lib/partida/card-model";
import { formatDueDate } from "@/lib/partida/due-date";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) =>
    createElement("a", { href, ...rest }, children),
}));

function panel(lang: Lang, dueDate: string | null, completedAt: string | null = null, nowMs?: number) {
  const t = dictionaries[lang];
  const copy = {
    categories: {}, editPartida: t.project.editPartida, dueLabel: t.pendingWork.dueLabel, overdue: t.pendingWork.overdue,
    dueDateLabel: t.project.dueDateLabel, moreActions: t.project.moreActions,
  } as unknown as PanelCopy;
  return renderToStaticMarkup(createElement(PartidaPanelView, {
    shell: { id: "p1", name: "N", progressPct: 10, completedAt, dueDate, tags: [], segmentName: null, segmentClosedAt: null },
    preview: null, canEdit: true, lang, nowMs, t: copy, formError: null, busy: false, offline: false, segments: [],
    onProgress() {}, onConclude() {}, onReopen() {}, onRename() {}, onMove() {}, onTags() {}, onDueDate() {},
  }));
}

describe.each(["es", "en"] as Lang[])("due date on the partida (%s)", (lang) => {
  const t = dictionaries[lang];

  it("shows the date and says when it is past", () => {
    const html = panel(lang, "2020-03-09");
    expect(html).toContain(`${t.pendingWork.dueLabel}: ${formatDueDate("2020-03-09", lang)}`);
    expect(html).toContain(t.pendingWork.overdue);
  });

  it("uses the provided server clock (nowMs) across Santo Domingo midnight instead of client time", () => {
    // 2026-12-06T03:59:59Z is 2026-12-05 23:59:59 in America/Santo_Domingo (not past due yet).
    const beforeMidnight = Date.parse("2026-12-06T03:59:59Z");
    // 2026-12-06T04:00:01Z is 2026-12-06 00:00:01 in America/Santo_Domingo (past due).
    const afterMidnight = Date.parse("2026-12-06T04:00:01Z");
    expect(panel(lang, "2026-12-05", null, beforeMidnight)).not.toContain(t.pendingWork.overdue);
    expect(panel(lang, "2026-12-05", null, afterMidnight)).toContain(t.pendingWork.overdue);
  });

  it("does not call a future or concluded partida past due", () => {
    expect(panel(lang, "2099-03-09")).not.toContain(t.pendingWork.overdue);
    expect(panel(lang, "2020-03-09", "2020-03-01T00:00:00Z")).not.toContain(t.pendingWork.overdue);
  });

  it("can be edited and cleared under Editar partida (the open menu's items)", () => {
    const html = renderToStaticMarkup(createElement(PanelMoreItems, {
      partidaId: "p1", name: "N", concluded: false, segmentClosed: false, dueDate: null, tags: [], segmentId: "", lang,
      t: { categories: {}, editPartida: t.project.editPartida, dueDateLabel: t.project.dueDateLabel } as unknown as PanelCopy,
      busy: false, segments: [],
      onConclude() {}, onReopen() {}, onRename() {}, onMove() {}, onTags() {}, onDueDate() {},
    }));
    expect(html).toContain(t.project.dueDateLabel);
    expect(html).toContain('name="dueDate"');
    expect(panel(lang, null)).not.toContain(`${t.pendingWork.dueLabel}:`);
  });


  it("shows on the card", () => {
    const now = new Date("2026-12-05T12:00:00Z");
    const card = partidaCardModel(
      { id: "p1", name: "N", progressPct: 10, dueDate: "2026-12-01" },
      { lang, now, blockName: null, recordCount: 0, lastActivityAt: null },
    );
    const html = renderToStaticMarkup(createElement(PartidaCardGrid, {
      cards: [card], onSelect() {}, emptyLabel: "",
      t: {
        recordsOne: "", recordsMany: "", noActivity: "", statusNotStarted: "", statusInProgress: "", statusConcluded: "",
        aging7: "", aging14: "", dueLabel: t.pendingWork.dueLabel, overdue: t.pendingWork.overdue,
        groupNotStarted: "", groupConcluded: "",
      },
    }));
    expect(html).toContain(`${t.pendingWork.dueLabel}: ${formatDueDate("2026-12-01", lang)}`);
    expect(html).toContain(t.pendingWork.overdue);
  });
});
