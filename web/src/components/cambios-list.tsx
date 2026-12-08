"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import type { ChangeStatus, RequestKind, RequestSeverity } from "@prisma/client";
import { formatDate, formatTimestamp } from "@/lib/format/datetime";
import type { Lang } from "@/i18n/dictionaries";
import type { CambiosCreate } from "@/components/cambios-create";
import { CambiosCreateSheet } from "@/components/cambios-create-sheet";
import { EmptyState } from "@/components/empty-state";
import { ClipboardPlus, Search, X } from "@/components/icons";
import { SealChip } from "@/components/seal-chip";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { requestHoldLine } from "@/lib/project/request-hold";
import { projectTabHref } from "@/lib/project/tabs";
import type { RequestLink } from "@/lib/project/request-rows";
import { foldForSearch } from "@/lib/text/fold";

type Row = {
  id: string;
  code: string;
  title: string;
  status: ChangeStatus;
  kind: RequestKind;
  severity: RequestSeverity;
  createdAt: Date | string;
  seal: string | null;
  segmentCount: number;
  reminderDueAt: Date | string | null;
  resolverName: string | null;
  segments: RequestLink[];
  partidas: RequestLink[];
};

type ListT = {
  empty: string;
  emptyHint: string;
  states: Record<ChangeStatus, string>;
  close: string;
  holdOpen: string;
  holdResolved: string;
  holdResolvedUnknown: string;
  holdDeadline: string;
  holdNoDeadline: string;
  seal: string;
  segmentCountOne: string;
  segmentsCount: string;
  clearSearch: string;
  reminderFuture: string;
  filterAll: string;
  filterStatusLabel: string;
  filterOpen: string;
  filterIntegrated: string;
  filterRejected: string;
  searchPlaceholder: string;
  noResultsHint: string;
} & React.ComponentProps<typeof CambiosCreate>["t"];

type StatusFilter = "ALL" | ChangeStatus;

const dotClass: Record<ChangeStatus, string> = { OPEN: "open", INTEGRATED: "merged", REJECTED: "rej" };
const severityClass: Record<RequestSeverity, string> = { IMPORTANT: "is-important", CRITICAL: "is-critical" };

export function CambiosList({
  projectId,
  rows,
  partidas,
  fixedSegment,
  lang,
  nowMs,
  t,
}: {
  projectId: string;
  /** Server render time: the relative "hace 5 min" text must match on hydration. */
  nowMs: number;
  rows: Row[];
  partidas: { id: string; name: string }[];
  fixedSegment?: { id: string; name: string };
  lang: Lang;
  t: ListT;
}) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [query, setQuery] = useState("");

  const kindLabel = (k: RequestKind) => (k === "ALERT" ? t.kindAlert : t.kindChange);
  const severityLabel = (s: RequestSeverity) => (s === "CRITICAL" ? t.severityCritical : t.severityImportant);
  const segmentUnitLabel = (n: number) =>
    n === 1 ? t.segmentCountOne : t.segmentsCount.replace("{n}", String(n));

  const counts = useMemo(() => {
    let open = 0;
    let integrated = 0;
    let rejected = 0;
    for (const r of rows) {
      if (r.status === "OPEN") open += 1;
      else if (r.status === "INTEGRATED") integrated += 1;
      else if (r.status === "REJECTED") rejected += 1;
    }
    return { all: rows.length, open, integrated, rejected };
  }, [rows]);

  const filtered = useMemo(() => {
    const q = foldForSearch(query.trim());
    return rows.filter((r) => {
      if (statusFilter !== "ALL" && r.status !== statusFilter) return false;
      if (!q) return true;
      const hay = foldForSearch(
        [
          r.code,
          r.title,
          r.kind === "ALERT" ? t.kindAlert : t.kindChange,
          r.severity === "CRITICAL" ? t.severityCritical : t.severityImportant,
          t.states[r.status],
          ...r.segments.map((s) => s.name),
          ...r.partidas.map((p) => p.name),
        ].join(" "),
      );
      return hay.includes(q);
    });
  }, [rows, statusFilter, query, t.kindAlert, t.kindChange, t.severityCritical, t.severityImportant, t.states]);

  const create = (
    <CambiosCreateSheet
      projectId={projectId}
      segments={partidas}
      fixedSegment={fixedSegment}
      t={t}
      lang={lang}
      futureMessage={t.reminderFuture}
      closeLabel={t.close}
    />
  );

  if (rows.length === 0) {
    return (
      <EmptyState
        icon={<ClipboardPlus size={20} />}
        title={t.empty}
        hint={t.emptyHint}
        action={create}
      />
    );
  }

  const filterItems = [
    { value: "ALL" as const, label: t.filterAll, count: counts.all },
    { value: "OPEN" as const, label: t.filterOpen, count: counts.open },
    { value: "INTEGRATED" as const, label: t.filterIntegrated, count: counts.integrated },
    { value: "REJECTED" as const, label: t.filterRejected, count: counts.rejected },
  ];

  const searchLabel = t.searchPlaceholder;
  const now = new Date(nowMs);

  return (
    <div className="flex flex-col gap-4">
      <div className="dash-toolbar m-0">
        <SegmentedControl
          items={filterItems}
          value={statusFilter}
          onChange={setStatusFilter}
          ariaLabel={t.filterStatusLabel}
          className="max-w-full overflow-x-auto"
        />

        <div className="flex items-center gap-2.5 flex-wrap flex-1 justify-end min-w-[220px]">
          <div className="dash-toolbar-search flex-1 min-w-[180px] max-w-xs">
            <div className="search-wrap m-0">
              <span className="icon" aria-hidden="true">
                <Search size={15} />
              </span>
              <input
                type="search"
                className="search-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchLabel}
                aria-label={searchLabel}
              />
              {query.length > 0 && (
                <button
                  type="button"
                  className="search-clear"
                  onClick={() => setQuery("")}
                  aria-label={t.clearSearch}
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
          {create}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Search size={20} />}
          title={t.noResults}
          hint={t.noResultsHint}
          action={
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setStatusFilter("ALL");
                setQuery("");
              }}
            >
              {t.clearSearch}
            </button>
          }
        />
      ) : (
        <div className="repo-list">
          {filtered.map((r) => {
            const createdAt = r.createdAt instanceof Date ? r.createdAt : new Date(r.createdAt);
            const reminderDueAt =
              r.reminderDueAt == null
                ? null
                : r.reminderDueAt instanceof Date
                  ? r.reminderDueAt
                  : new Date(r.reminderDueAt);
            const hold = requestHoldLine(
              {
                status: r.status,
                resolverName: r.resolverName,
                deadlineText: reminderDueAt ? formatDate(reminderDueAt, lang) : null,
              },
              {
                open: t.holdOpen,
                resolvedBy: t.holdResolved,
                resolvedUnknown: t.holdResolvedUnknown,
                deadline: t.holdDeadline,
                noDeadline: t.holdNoDeadline,
              },
            );
            return (
              <article key={r.id} className="cr-row">
                <span className={`pdot ${dotClass[r.status]} mt-1.5`} aria-hidden="true" />
                <div className="cr-main">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/app/projects/${projectId}/cambios/${r.id}`} className="cr-title">
                      <span className="mono text-[var(--steel)] mr-1.5">{r.code}</span>
                      {r.title}
                    </Link>
                    <span className={`severity-chip ${severityClass[r.severity]}`}>
                      <span className="severity-dot" aria-hidden="true" />
                      {severityLabel(r.severity)}
                    </span>
                  </div>
                  <span className="cr-meta">
                    {kindLabel(r.kind)} · {segmentUnitLabel(r.segmentCount)} · {t.states[r.status]} ·{" "}
                    {formatTimestamp(createdAt, lang, now)}
                  </span>
                  {r.seal && <SealChip app label={t.seal} hash={r.seal} />}
                  <span className="cr-hold">{hold}</span>
                  {(r.segments.length > 0 || r.partidas.length > 0) && (
                    <span className="cr-links">
                      {r.segments.map((s) => (
                        <Link key={s.id} href={projectTabHref(projectId, "partidas", { block: s.id })}>
                          {s.name}
                        </Link>
                      ))}
                      {r.partidas.map((p) => (
                        <Link key={p.id} href={`/app/partidas/${p.id}`}>
                          {p.name}
                        </Link>
                      ))}
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
