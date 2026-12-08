"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { EmptyState } from "@/components/empty-state";
import { FileText, Search, X } from "@/components/icons";
import { PlanoViewer } from "@/components/plano-viewer";
import { matchesPlanosQuery } from "@/lib/planos/match";
import { replaceUrlPreservingState } from "@/lib/ui/replace-url";

export type PlanoCard = {
  id: string;
  url: string;
  thumbUrl: string | null;
  name: string;
  fileName: string | null;
  fileType: string;
  kind: string;
  uploader: string;
  dateText: string;
};

export type PlanosGridT = {
  empty: string;
  emptyHint?: string;
  uploadedBy: string;
  search: string;
  searchCount: string;
  searchEmpty: string;
  searchClear: string;
  updated: string;
  back: string;
  zoomIn: string;
  zoomOut: string;
  viewerLoading: string;
  viewerError: string;
  viewerTruncated: string;
  fitWidth?: string;
  pageOf?: string;
  openOriginal?: string;
  zoomHint?: string;
  retry?: string;
  fileTypes: Record<string, string>;
};

function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ""));
}

export function PlanosGrid({
  docs,
  initialQuery,
  t,
  onViewingChange,
  toolbarAction,
  emptyAction,
}: {
  docs: PlanoCard[];
  initialQuery: string;
  t: PlanosGridT;
  onViewingChange?: (viewing: boolean) => void;
  toolbarAction?: ReactNode;
  emptyAction?: ReactNode;
}) {
  const [q, setQ] = useState(initialQuery);
  const [openId, setOpenId] = useState<string | null>(null);
  const filtered = useMemo(() => docs.filter((d) => matchesPlanosQuery(d, q)), [docs, q]);
  const open = docs.find((d) => d.id === openId) ?? null;

  useEffect(() => {
    const id = window.setTimeout(() => {
      const url = new URL(window.location.href);
      const current = url.searchParams.get("pq") ?? "";
      const next = q.trim();
      if (next === current) return;
      if (next) url.searchParams.set("pq", next);
      else url.searchParams.delete("pq");
      replaceUrlPreservingState(url);
    }, 250);
    return () => window.clearTimeout(id);
  }, [q]);

  if (docs.length === 0) {
    return (
      <EmptyState
        icon={<FileText size={20} />}
        title={t.empty}
        hint={t.emptyHint ?? ""}
        action={emptyAction ?? null}
      />
    );
  }

  return (
    <div>
      <div className="planos-head">
        <div className="dash-toolbar-search flex-1 min-w-[220px]">
          <div className="search-wrap m-0">
            <span className="icon" aria-hidden="true">
              <Search size={15} />
            </span>
            <input
              type="search"
              enterKeyHint="search"
              className="search-input"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t.search}
              aria-label={t.search}
            />
            {q.length > 0 && (
              <button
                type="button"
                className="search-clear"
                onClick={() => setQ("")}
                aria-label={t.searchClear}
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="page-count-pill">
            {fill(t.searchCount, { shown: filtered.length, total: docs.length })}
          </span>
          {toolbarAction}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Search size={20} />}
          title={t.searchEmpty}
          hint={t.search}
          action={
            <button
              type="button"
              className="btn btn-ghost btn-sm planos-search-clear"
              onClick={() => setQ("")}
            >
              {t.searchClear}
            </button>
          }
        />
      ) : (
        <div className="planos-grid">
          {filtered.map((d) => (
            <button
              key={d.id}
              type="button"
              className="planos-card"
              onClick={() => {
                setOpenId(d.id);
                onViewingChange?.(true);
              }}
            >
              <div className="planos-thumb">
                {d.thumbUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={d.thumbUrl} alt="" width={480} height={360} loading="lazy" decoding="async" />
                ) : (
                  <div className="planos-thumb-fallback">
                    <FileText size={22} />
                    <span className="mono">{t.fileTypes[d.fileType] ?? d.fileType}</span>
                  </div>
                )}
              </div>
              <div className="planos-card-body">
                <div className="planos-card-name">{d.name}</div>
                <div className="planos-card-meta">
                  <span>{t.uploadedBy} {d.uploader}</span>
                  <span aria-hidden="true">·</span>
                  <span>{d.dateText}</span>
                  {d.kind === "PLANO_ACTUALIZADO" && (
                    <span className="state-badge is-active">{t.updated}</span>
                  )}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {open && (
        <PlanoViewer
          url={open.url}
          name={open.name}
          fileType={open.fileType}
          onClose={() => {
            setOpenId(null);
            onViewingChange?.(false);
          }}
          t={t}
        />
      )}
    </div>
  );
}
