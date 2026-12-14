"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { RenameSegmentForm } from "@/components/project-edit-controls";
import { BloqueLabel } from "@/components/bloque-label";
import { NewPartidaSheet } from "@/components/new-record-sheets";
import { PartidaFilterBar, type PartidaFacets } from "@/components/partida-filter-bar";
import { PartidaCardGrid, ROW_LAYOUT_THRESHOLD } from "@/components/partida-card-grid";
import { EmptyState } from "@/components/empty-state";
import { applyPartidaNameFilter, shouldAdoptUrlQuery } from "@/lib/project/partida-filter";
import { partidaCardModel } from "@/lib/partida/card-model";
import { replaceUrlPreservingState } from "@/lib/ui/replace-url";
import type { Lang } from "@/i18n/dictionaries";

export type PartidaTreeRow = {
  id: string;
  name: string;
  progressPct: number;
  segmentId?: string | null;
  completedAt?: string | null;
  dueDate?: string | null;
  tags?: { tag: { name: string } }[];
  lastActivityAt?: string | null;
  recordCount?: number;
};

type TreeT = {
  ungrouped: string; newPartida: string; add: string;
  segmentPlaceholder: string; newSegment: string; addSegment: string;
  rename: string; save: string; move: string; moveTo: string;
  searchPartidas: string; allBlocks: string; filter: string; clear: string; optional: string; noResults: string;
  facetTags: string; facetProgress: string; facetProgressMin: string; facetProgressMax: string;
  facetOpenCambios: string; facetCreated: string; facetCreatedFrom: string; facetCreatedTo: string;
  blockClosedNoCreate: string;
  emptyBlockTitle: string; emptyBlockHint: string; emptyBlockViewerHint: string; emptyBlockBack: string;
  concluded: string; aging7: string; aging14: string; noActivity: string;
  recordsOne: string; recordsMany: string; statusNotStarted: string; statusInProgress: string;
  newPartidaButton: string; close: string;
  dueDateLabel: string; dueLabel: string; overdue: string;
  groupNotStarted: string; groupConcluded: string;
  clearSearch?: string;
};

type ActiveBlock = { id: string; name: string; closedAt: Date | string | null } | null;

type FilterState = { q: string; block: string; tags: string[]; progressMin: number | null; progressMax: number | null; openCambios: boolean; createdFrom: Date | null; createdTo: Date | null; total: number; hasFilters: boolean;
  /** Partidas in the bloque before any filter, so an empty grid can say which empty it is. */
  scopeTotal: number;
};

/**
 * The bloque workspace's list side: search bar, then the partidas as cards.
 * Owns the name query so typing filters the cards at once, while `q` follows
 * into the URL (replaceState, no navigation) for sharing and reloads.
 */
export function ProjectFileTree({
  projectId, segments, ungrouped, selectedId, isAdmin, filters, facets, activeBlock, lang, nowMs, t, onSelect,
}: {
  projectId: string;
  segments: { id: string; name: string; partidas: PartidaTreeRow[] }[];
  ungrouped: PartidaTreeRow[];
  selectedId?: string;
  isAdmin: boolean;
  filters: FilterState;
  facets: PartidaFacets;
  activeBlock: ActiveBlock;
  lang: Lang;
  /** Server clock for relative times and overdue. A client `new Date()` would disagree on hydration. */
  nowMs: number;
  t: TreeT;
  onSelect: (id: string) => void;
}) {
  const [q, setQ] = useState(filters.q);
  // The last q this box wrote to the URL. A refresh echoes it (or an older one)
  // back as filters.q; neither may overwrite what is being typed.
  const lastWritten = useRef(filters.q);
  const prevBlock = useRef(filters.block);
  useEffect(() => {
    const blockChanged = prevBlock.current !== filters.block;
    prevBlock.current = filters.block;
    const inUrl = new URL(window.location.href).searchParams.get("q") ?? "";
    if (!shouldAdoptUrlQuery(filters.q, lastWritten.current, inUrl, blockChanged)) return;
    lastWritten.current = filters.q;
    setQ(filters.q);
  }, [filters.q, filters.block]);

  const named = useMemo(
    () => applyPartidaNameFilter(segments, ungrouped, q, filters.hasFilters),
    [segments, ungrouped, q, filters.hasFilters],
  );

  useEffect(() => {
    const id = window.setTimeout(() => {
      const url = new URL(window.location.href);
      const current = url.searchParams.get("q") ?? "";
      const next = q.trim();
      lastWritten.current = next;
      if (next === current) return;
      if (next) url.searchParams.set("q", next);
      else url.searchParams.delete("q");
      replaceUrlPreservingState(url);
    }, 250);
    return () => window.clearTimeout(id);
  }, [q]);

  const now = new Date(nowMs);
  const toCard = (row: PartidaTreeRow, blockName: string) => partidaCardModel(row, {
    lang, now, blockName,
    recordCount: row.recordCount ?? 0,
    lastActivityAt: row.lastActivityAt ? new Date(row.lastActivityAt) : null,
  });
  const cards = [
    ...named.segments.flatMap((s) => s.partidas.map((row) => toCard(row, s.name))),
    ...named.ungrouped.map((row) => toCard(row, t.ungrouped)),
  ];

  // With nothing in the bloque yet, "Nueva partida" moves into the empty state,
  // so there is still only one of it.
  const isEmpty = filters.scopeTotal === 0;
  const closed = Boolean(activeBlock?.closedAt);
  const canCreate = isAdmin && !closed;
  // WS4C: creation always targets the active block implicitly — no free-typed
  // segment name and no "create another block" control here (block creation
  // stays at the project overview level, via BloqueCards' own sheet).
  const newPartida = (
    <NewPartidaSheet
      projectId={projectId}
      segmentName={activeBlock?.name ?? null}
      lang={lang}
      t={{ newPartidaButton: t.newPartidaButton, newPartida: t.newPartida, add: t.add, close: t.close, dueDateLabel: t.dueDateLabel }}
    />
  );

  return (
    <div className="tree">
      <PartidaFilterBar
        projectId={projectId}
        block={filters.block}
        q={q}
        onQueryChange={setQ}
        // Clear the box here too: when the page loaded with no q, the
        // navigation leaves filters.q unchanged, so the sync effect never
        // runs and the typed name would keep filtering the cards.
        onClear={() => { lastWritten.current = ""; setQ(""); }}
        hasFilters={named.hasFilters}
        facets={facets}
        lang={lang}
        t={t}
      />
      {(activeBlock || isAdmin) && (
        <div className="partida-grid-head">
          {activeBlock ? <BloqueLabel name={activeBlock.name} /> : <span />}
          {isAdmin && (
            <div className="partida-grid-actions">
              {activeBlock && <RenameSegmentForm segmentId={activeBlock.id} currentName={activeBlock.name} t={t} />}
              {closed
                ? !isEmpty && <p className="text-steel text-xs m-0">{t.blockClosedNoCreate}</p>
                : !isEmpty && newPartida}
            </div>
          )}
        </div>
      )}
      {isEmpty ? (
        <EmptyState
          title={t.emptyBlockTitle}
          hint={closed ? t.blockClosedNoCreate : canCreate ? t.emptyBlockHint : t.emptyBlockViewerHint}
          action={canCreate ? newPartida : { href: `/app/projects/${projectId}`, label: t.emptyBlockBack }}
        />
      ) : (
        <PartidaCardGrid
          key={activeBlock?.id ?? "all"}
          cards={cards}
          selectedId={selectedId}
          onSelect={onSelect}
          emptyLabel={t.noResults}
          searchActive={facets.hasActive || q.trim() !== ""}
          compact={filters.scopeTotal > ROW_LAYOUT_THRESHOLD}
          t={{
            recordsOne: t.recordsOne, recordsMany: t.recordsMany, noActivity: t.noActivity,
            statusNotStarted: t.statusNotStarted, statusInProgress: t.statusInProgress, statusConcluded: t.concluded,
            aging7: t.aging7, aging14: t.aging14,
            dueLabel: t.dueLabel, overdue: t.overdue,
            groupNotStarted: t.groupNotStarted, groupConcluded: t.groupConcluded,
          }}
        />
      )}
    </div>
  );
}
