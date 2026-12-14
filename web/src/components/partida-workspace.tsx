"use client";
import { startTransition, useCallback, useEffect, useOptimistic, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { concludePartidaForm, reopenPartidaForm } from "@/app/actions/lifecycle";
import { updatePartidaProgressForm } from "@/app/actions/partida-progress";
import { movePartidaForm, renamePartidaForm, setPartidaDueDateForm } from "@/app/actions/project-edit";
import { setPartidaTagsForm } from "@/app/actions/partida-tags";
import type { FormError } from "@/lib/errors/form-result";
import type { Lang } from "@/i18n/dictionaries";
import type { PartidaPreview } from "@/lib/partida/preview";
import { PartidaPanelView, type PanelCopy, type PartidaPanelShell } from "@/components/partida-panel";
import { ProjectFileTree, type PartidaTreeRow } from "@/components/project-file-tree";
import { Sheet } from "@/components/sheet";
import { replaceUrlPreservingState } from "@/lib/ui/replace-url";

type SegmentGroup = { id: string; name: string; closedAt: string | null; partidas: PartidaTreeRow[] };

type TreeT = Parameters<typeof ProjectFileTree>[0]["t"];
type TreeFilters = Parameters<typeof ProjectFileTree>[0]["filters"];
type TreeFacets = Parameters<typeof ProjectFileTree>[0]["facets"];
type ActiveBlock = Parameters<typeof ProjectFileTree>[0]["activeBlock"];

type RowPatch = Partial<Pick<PartidaTreeRow, "name" | "progressPct" | "completedAt" | "dueDate" | "segmentId" | "tags">>;

type Rows = { segments: SegmentGroup[]; ungrouped: PartidaTreeRow[] };

function patchGroups(rows: Rows, id: string, patch: RowPatch): Rows {
  const apply = (row: PartidaTreeRow): PartidaTreeRow => row.id === id ? { ...row, ...patch } : row;
  return {
    segments: rows.segments.map((s) => ({ ...s, partidas: s.partidas.map(apply) })),
    ungrouped: rows.ungrouped.map(apply),
  };
}

function rowPatchFrom(data: PartidaPreview): RowPatch {
  return {
    name: data.name,
    progressPct: data.progressPct,
    completedAt: data.completedAt,
    dueDate: data.dueDate,
    tags: data.tags.map((name) => ({ tag: { name } })),
    segmentId: data.segment?.id ?? null,
  };
}

function findShell(segments: SegmentGroup[], ungrouped: PartidaTreeRow[], id: string | undefined): PartidaPanelShell | null {
  if (!id) return null;
  for (const s of segments) {
    const row = s.partidas.find((p) => p.id === id);
    if (row) {
      return {
        id: row.id,
        name: row.name,
        progressPct: row.progressPct,
        completedAt: row.completedAt ?? null,
        dueDate: row.dueDate ?? null,
        tags: (row.tags ?? []).map((x) => x.tag.name),
        segmentId: s.id,
        segmentName: s.name,
        segmentClosedAt: s.closedAt,
      };
    }
  }
  const row = ungrouped.find((p) => p.id === id);
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    progressPct: row.progressPct,
    completedAt: row.completedAt ?? null,
    dueDate: row.dueDate ?? null,
    tags: (row.tags ?? []).map((x) => x.tag.name),
    segmentId: null,
    segmentName: null,
    segmentClosedAt: null,
  };
}

type PanelAction = "progress" | "conclude" | "reopen" | "rename" | "move" | "tags" | "dueDate";

const PANEL_ACTIONS: Record<PanelAction, (prev: FormError | null, formData: FormData) => Promise<FormError | null>> = {
  progress: updatePartidaProgressForm,
  conclude: concludePartidaForm,
  reopen: reopenPartidaForm,
  rename: renamePartidaForm,
  move: movePartidaForm,
  tags: setPartidaTagsForm,
  dueDate: setPartidaDueDateForm,
};

export function PartidaWorkspace({
  projectId,
  segments: initialSegments,
  ungrouped: initialUngrouped,
  segmentOptions,
  selectedId: initialSelectedId,
  initialPreview,
  canEdit,
  filters,
  facets,
  activeBlock,
  lang,
  nowMs,
  treeT,
  panelT,
}: {
  projectId: string;
  segments: SegmentGroup[];
  ungrouped: PartidaTreeRow[];
  segmentOptions: { id: string; name: string }[];
  selectedId?: string;
  initialPreview: PartidaPreview | null;
  canEdit: boolean;
  filters: TreeFilters;
  facets: TreeFacets;
  activeBlock: ActiveBlock;
  lang: Lang;
  nowMs: number;
  treeT: TreeT;
  panelT: PanelCopy;
}) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState(initialSelectedId);
  const [rows, setRows] = useState<Rows>({ segments: initialSegments, ungrouped: initialUngrouped });
  const [preview, setPreview] = useState<PartidaPreview | null>(
    initialPreview && initialPreview.id === initialSelectedId ? initialPreview : null,
  );
  const [offline, setOffline] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const refetchAbortRef = useRef<AbortController | null>(null);
  const skipFirstFetch = useRef(Boolean(initialPreview && initialPreview.id === initialSelectedId));

  useEffect(() => {
    setRows({ segments: initialSegments, ungrouped: initialUngrouped });
  }, [initialSegments, initialUngrouped]);

  // Both optimistic layers live only while a save's transition is pending, so
  // a failed save puts the panel AND the list row back on their own.
  const [optPreview, applyPreview] = useOptimistic(preview, (current, patch: Partial<PartidaPreview>) => (
    current ? { ...current, ...patch } : current
  ));
  const [optRows, applyOptRow] = useOptimistic(rows, (current, change: { id: string; patch: RowPatch }) => (
    patchGroups(current, change.id, change.patch)
  ));

  // Functional, so a response that lands late patches the rows as they are
  // now, never a snapshot from when the request started.
  const applyRowPatch = useCallback((id: string, patch: RowPatch) => {
    setRows((current) => patchGroups(current, id, patch));
  }, []);

  // `?p=` names the open partida, always written with replaceState: the sheet
  // owns the one history entry (lib/ui/sheet-history.ts), so Back closes it.
  // This runs after the sheet's own effect (child effects first), so `p` lands
  // on the sheet's entry and the entry underneath never carries it: popping
  // back, by gesture or by Escape, lands on the workspace without `p`.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (selectedId) url.searchParams.set("p", selectedId);
    else url.searchParams.delete("p");
    if (url.href === window.location.href) return;
    replaceUrlPreservingState(url);
  }, [selectedId]);

  const select = useCallback((id: string) => setSelectedId(id), []);
  const closePanel = useCallback(() => setSelectedId(undefined), []);
  // When opened from a URL that already carries `?p=` (deep link, reload,
  // Volver from Cuaderno, bloque breadcrumb), strip `p` from the underlying
  // entry before pushing `{ sheet: true }` with the original URL so every
  // close path pops onto an entry without `p` and never reopens on popstate.
  const prepareSheetHistory = useCallback(() => {
    const current = new URL(window.location.href);
    if (!current.searchParams.has("p")) return;
    const base = new URL(current.href);
    base.searchParams.delete("p");
    window.history.replaceState(window.history.state, "", base.href);
    return current.href;
  }, []);

  // The sheet hands focus back to the button that opened it. When concluding or
  // reopening moved that row to another group the button is gone, so focus
  // would drop to the page: fall back to the row now, else its group, else the list.
  const prevSelected = useRef<string | undefined>(undefined);
  useEffect(() => {
    const was = prevSelected.current;
    prevSelected.current = selectedId;
    if (!was || selectedId) return;
    const id = window.setTimeout(() => {
      const active = document.activeElement;
      if (active && active !== document.body) return;
      const summary = () => document.querySelector<HTMLElement>("details.partida-group > summary");
      // A button inside a closed <details> still has an offsetParent, and focus()
      // on it does nothing, so judge by the details and confirm the focus landed.
      const tryFocus = (el: HTMLElement | null | undefined) => {
        if (!el || el.closest("details:not([open])")) return false;
        el.focus();
        return document.activeElement === el;
      };
      const row = document.querySelector<HTMLElement>(`[data-partida-id="${CSS.escape(was)}"]`);
      if (tryFocus(row)) return;
      // Concluded into the collapsed group: land on that group's summary.
      const closed = row?.closest("details:not([open])")?.querySelector<HTMLElement>(":scope > summary");
      if (closed) {
        closed.focus();
        return;
      }
      // Gone from the list (moved or archived): the top of the list, then the group summary.
      if (tryFocus(Array.from(document.querySelectorAll<HTMLElement>(".partida-card-btn")).find((el) => !el.closest("details:not([open])")))) return;
      summary()?.focus();
    }, 50);
    return () => window.clearTimeout(id);
  }, [selectedId]);

  // Browser Forward onto the sheet's own entry (it carries `?p=`) opens that
  // partida again; the sheet adopts the entry instead of pushing another
  // (lib/ui/sheet-history.ts). Pops onto an entry without `p` are the sheet's
  // business: a user Back closes it through its own listener, and its own
  // deferred back() must not clear a partida opened in the meantime.
  useEffect(() => {
    const onPop = () => {
      const p = new URL(window.location.href).searchParams.get("p");
      if (p) setSelectedId(p);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setPreview(null);
      setLoadingPreview(false);
      setOffline(false);
      return;
    }
    if (skipFirstFetch.current && preview?.id === selectedId) {
      skipFirstFetch.current = false;
      setLoadingPreview(false);
      return;
    }
    skipFirstFetch.current = false;
    const ac = new AbortController();
    // Clear previous partida's preview immediately to avoid stale entry bleed
    // while the newly selected partida's preview is fetching.
    setPreview((current) => (current?.id === selectedId ? current : null));
    setFormError(null);
    setOffline(false);
    setLoadingPreview(true);
    fetch(`/api/partidas/${selectedId}/preview`, { signal: ac.signal, cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("fail");
        return res.json() as Promise<PartidaPreview>;
      })
      .then((data) => {
        setPreview(data);
        applyRowPatch(data.id, rowPatchFrom(data));
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setOffline(true);
      })
      .finally(() => {
        if (!ac.signal.aborted) setLoadingPreview(false);
      });
    return () => {
      ac.abort();
      refetchAbortRef.current?.abort();
    };
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps -- fetch only on selection change

  async function refetch(id: string) {
    if (selectedIdRef.current !== id) return;
    refetchAbortRef.current?.abort();
    const ac = new AbortController();
    refetchAbortRef.current = ac;
    try {
      const res = await fetch(`/api/partidas/${id}/preview`, { signal: ac.signal, cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json() as PartidaPreview;
      applyRowPatch(data.id, rowPatchFrom(data));
      if (!ac.signal.aborted && selectedIdRef.current === id) {
        setPreview(data);
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      throw err;
    } finally {
      if (refetchAbortRef.current === ac) refetchAbortRef.current = null;
    }
  }

  // The whole save is one async transition: the optimistic patches hold until
  // the server answers and the real data is in, then drop away (and revert on
  // failure, since nothing replaced them).
  function run(action: PanelAction, id: string, fields: Record<string, string>, previewPatch: Partial<PartidaPreview>, rowPatch: RowPatch) {
    const fd = new FormData();
    fd.set("partidaId", id);
    for (const [key, value] of Object.entries(fields)) fd.set(key, value);
    setFormError(null);
    setBusyId(id);
    startTransition(async () => {
      applyPreview(previewPatch);
      applyOptRow({ id, patch: rowPatch });
      try {
        // The *Form wrappers return the viewer's sentence (UserError key) instead
        // of throwing: Next masks thrown action messages in production.
        const result = await PANEL_ACTIONS[action](null, fd);
        if (result?.error) {
          if (selectedIdRef.current === id) setFormError(result.error);
          return;
        }
        await refetch(id);
        router.refresh();
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        // The request itself failed (offline, or the server never answered).
        if (selectedIdRef.current === id) setFormError(panelT.panelOffline);
      } finally {
        setBusyId((current) => (current === id ? null : current));
      }
    });
  }

  const shell = findShell(optRows.segments, optRows.ungrouped, selectedId);

  // The open partida left this grid (moved to another bloque, deleted, or
  // hidden by the filter): the sheet has closed, so drop the selection too,
  // which also takes `?p=` out of the address bar.
  const selectionLost = Boolean(selectedId) && !shell;
  useEffect(() => {
    if (selectionLost) setSelectedId(undefined);
  }, [selectionLost]);

  return (
    <div className="workspace">
      <div className="workspace-list">
        <ProjectFileTree
          projectId={projectId}
          segments={optRows.segments}
          ungrouped={optRows.ungrouped}
          selectedId={selectedId}
          isAdmin={canEdit}
          filters={filters}
          facets={facets}
          activeBlock={activeBlock}
          lang={lang}
          nowMs={nowMs}
          t={treeT}
          onSelect={select}
        />
      </div>
      <Sheet
        open={Boolean(shell)}
        title={optPreview?.name ?? shell?.name ?? ""}
        onClose={closePanel}
        beforeHistoryPush={prepareSheetHistory}
        closeLabel={panelT.panelClose}
        wrapTitle
      >
        {shell && (
          <PartidaPanelView
            shell={shell}
            preview={optPreview && optPreview.id === shell.id ? optPreview : null}
            loadingPreview={loadingPreview}
            canEdit={canEdit}
            lang={lang}
            nowMs={nowMs}
            t={panelT}
            formError={formError}
            busy={busyId === shell.id}
            offline={offline}
            segments={segmentOptions}
            onProgress={(id, progressPct) => run("progress", id, { progressPct: String(progressPct) }, { progressPct }, { progressPct })}
            onConclude={(id) => {
              const completedAt = new Date().toISOString();
              run("conclude", id, {}, { completedAt, progressPct: 100 }, { completedAt, progressPct: 100 });
            }}
            onReopen={(id) => run("reopen", id, {}, { completedAt: null }, { completedAt: null })}
            onRename={(id, name) => run("rename", id, { name }, { name }, { name })}
            onMove={(id, segmentId) => run("move", id, { segmentId }, {}, { segmentId: segmentId || null })}
            onDueDate={(id, value) => {
              const dueDate = value || null;
              run("dueDate", id, { dueDate: value }, { dueDate }, { dueDate });
            }}
            onTags={(id, tags) => {
              const names = tags.split(",").map((x) => x.trim()).filter(Boolean);
              run("tags", id, { tags }, { tags: names }, { tags: names.map((name) => ({ tag: { name } })) });
            }}
          />
        )}
      </Sheet>
    </div>
  );
}
