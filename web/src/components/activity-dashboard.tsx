"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Role } from "@prisma/client";
import type { Dict, Lang } from "@/i18n/dictionaries";
import { markAllSitesSeen } from "@/app/actions/activity";
import { ActivityStatLine } from "@/components/activity-stat-line";
import { ActivityTree, localizedNodeName } from "@/components/activity-tree";
import { ActivityTreeDiagram } from "@/components/activity-tree-diagram";
import { EmptyState } from "@/components/empty-state";
import { HomeTabs } from "@/components/home-tabs";
import {
  Activity,
  Check,
  ClipboardPlus,
  ExternalLink,
  FileText,
  Filter,
  Folder,
  Layers,
  Pencil,
  ShieldCheck,
  TreeDiagram,
  X,
} from "@/components/icons";
import { SeverityMarker } from "@/components/severity-marker";
import { Sheet } from "@/components/sheet";
import { SubmitButton } from "@/components/submit-button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  buildStatSheetGroups,
  collapseConsecutiveMovements,
  computeStatCounts,
  groupTimelineEntriesByDay,
  parseSheetKind,
  previousCalendarDay,
  resolveInitialSheet,
  TIMELINE_INITIAL_LIMIT,
  TIMELINE_LIMIT_STEP,
} from "@/lib/activity/aggregate";
import { findNodePath, nodeMatches } from "@/lib/activity/tree";
import {
  ACTIVITY_WINDOWS,
  DEFAULT_ACTIVITY_WINDOW,
  type ActivityDashboardData,
  type ActivityFilters,
  type ActivityKind,
  type ActivityMovement,
  type ActivitySheetKind,
  type ActivityTimelineEntry,
  type ActivityTimelineGroup,
  type ActivityWindowDays,
} from "@/lib/activity/types";
import { formatCalendarDay, formatRecordTime, formatTimestamp } from "@/lib/format/datetime";
import { roleLabel } from "@/lib/format/role";
import { zonedDate } from "@/lib/time/zone";

const VIEW_MODE_STORAGE_KEY = "r360_activity_view";

export type ActivityTreeViewMode = "tree" | "folders";

function roleAvatarClass(role: Role | null): string {
  if (role === "ADMIN" || role === "SUPERADMIN") return "role-admin";
  if (role === "MANAGER") return "role-manager";
  if (role === "SUPERVISOR") return "role-supervisor";
  return "role-resident";
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "R";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function kindIcon(kind: ActivityKind) {
  switch (kind) {
    case "registro":
      return <Pencil size={14} />;
    case "solicitud":
      return <ClipboardPlus size={14} />;
    case "documento":
      return <Folder size={14} />;
    case "informe":
      return <FileText size={14} />;
    case "firma":
      return <ShieldCheck size={14} />;
    case "estructura":
      return <Layers size={14} />;
  }
}

function buildActivityUrl(params: {
  windowDays?: ActivityWindowDays;
  nodeId?: string | null;
  sheet?: ActivitySheetKind | null;
  actorId?: string | null;
  kind?: ActivityKind | null;
  onlyUnread?: boolean;
  limit?: number;
}): string {
  const qs = new URLSearchParams();
  if (params.windowDays && params.windowDays !== DEFAULT_ACTIVITY_WINDOW) {
    qs.set("window", `${params.windowDays}d`);
  }
  if (params.nodeId) qs.set("node", params.nodeId);
  if (params.sheet) qs.set("sheet", params.sheet);
  if (params.actorId) qs.set("actorId", params.actorId);
  if (params.kind) qs.set("kind", params.kind);
  if (params.onlyUnread) qs.set("status", "unread");
  if (params.limit && params.limit > TIMELINE_INITIAL_LIMIT) {
    qs.set("limit", String(params.limit));
  }
  const s = qs.toString();
  return s ? `/app?${s}` : "/app";
}

function movementTitleText(m: ActivityMovement, A: Dict["activity"]): string {
  if (m.title) return m.title;
  if (m.kind === "documento") return A.untitledDoc;
  return A.noTextFallback;
}

function groupedSummaryText(group: ActivityTimelineGroup, A: Dict["activity"]): string {
  if (group.actorName) {
    return A.groupedWithActor[group.eventType]
      .replace("{actor}", group.actorName)
      .replace("{count}", String(group.count));
  }
  return A.groupedNoActor[group.eventType].replace("{count}", String(group.count));
}

function dayHeading(dayKey: string, now: Date, lang: Lang, A: Dict["activity"]): string {
  const today = zonedDate(now);
  if (dayKey === today) return A.dayToday;
  const yesterday = previousCalendarDay(today);
  if (dayKey === yesterday) return A.dayYesterday;
  return formatCalendarDay(dayKey, lang);
}

function movementTreePath(m: ActivityMovement, A: Dict["activity"]): string {
  const parts: string[] = [m.projectName];

  if (m.kind === "documento") {
    if (m.location?.segmentName) {
      parts.push(m.location.segmentName, A.treeBlockPlans);
    } else if (m.location?.segmentId) {
      parts.push(A.treeBlockPlans);
    } else {
      parts.push(A.treeSitePlans);
    }
    return parts.join(" / ");
  }

  if (m.kind === "solicitud") {
    const segNames = (m.links?.segments ?? []).map((s) => s.name).filter(Boolean);
    const ptNames = (m.links?.partidas ?? []).map((p) => p.name).filter(Boolean);
    if (segNames.length > 0) {
      parts.push(segNames.length === 1 ? segNames[0] : `${segNames[0]} (+${segNames.length - 1})`);
    }
    if (ptNames.length === 1) {
      parts.push(ptNames[0]);
    } else {
      parts.push(A.treeRequests);
    }
    return parts.join(" / ");
  }

  if (m.location?.segmentName) {
    parts.push(m.location.segmentName);
  } else if (m.location?.partidaId) {
    parts.push(A.treeNoBlock);
  }
  if (m.location?.partidaName) {
    parts.push(m.location.partidaName);
  }

  return parts.join(" / ");
}

function sheetTitleFor(kind: ActivitySheetKind, A: Dict["activity"]): string {
  switch (kind) {
    case "unread":
      return A.sheetUnreadTitle;
    case "registro":
      return A.sheetRegistroTitle;
    case "solicitud":
      return A.sheetSolicitudTitle;
    case "documento":
      return A.sheetDocumentoTitle;
    case "firma":
      return A.sheetFirmaTitle;
  }
}

export function ActivityDashboard({
  data,
  filters,
  initialSheet,
  initialViewMode,
  timelineLimit,
  lang,
  t,
}: {
  data: ActivityDashboardData;
  filters: ActivityFilters;
  initialSheet?: ActivitySheetKind;
  initialViewMode?: ActivityTreeViewMode;
  timelineLimit: number;
  lang: Lang;
  t: Dict;
}) {
  const A = t.activity;

  const [viewMode, setViewMode] = useState<ActivityTreeViewMode>(
    () => initialViewMode ?? "tree",
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(data.activeNodeId);
  const [activeSheet, setActiveSheet] = useState<ActivitySheetKind | null>(
    () => resolveInitialSheet(initialSheet, data) ?? null,
  );
  const [selectedEntry, setSelectedEntry] = useState<ActivityTimelineEntry | null>(null);
  const [actorId, setActorId] = useState<string | null>(filters.actorId ?? null);
  const [kindFilter, setKindFilter] = useState<ActivityKind | null>(filters.kind ?? null);
  const [onlyUnreadFilter, setOnlyUnreadFilter] = useState<boolean>(Boolean(filters.onlyUnread));
  const [visibleLimit, setVisibleLimit] = useState<number>(timelineLimit);
  const hasInteractedRef = useRef(false);
  const prevSheetRef = useRef<ActivitySheetKind | null>(
    resolveInitialSheet(initialSheet, data) ?? null,
  );
  const activeSheetRef = useRef<ActivitySheetKind | null>(activeSheet);
  activeSheetRef.current = activeSheet;
  const closingSheetBackRef = useRef(false);
  const desiredUrlRef = useRef<string>("");

  // Resolve initial view mode when no cookie was set: honor localStorage if
  // saved, otherwise default to Carpetas on phones (< 640px) and Árbol on wider screens.
  useEffect(() => {
    if (initialViewMode) return;
    if (typeof window === "undefined") return;
    try {
      const saved = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
      if (saved === "tree" || saved === "folders") {
        setViewMode(saved);
        return;
      }
    } catch {
      // ignore storage errors
    }
    if (window.matchMedia?.("(max-width: 639px)")?.matches) {
      setViewMode("folders");
    }
  }, [initialViewMode]);

  const handleChangeViewMode = useCallback((next: ActivityTreeViewMode) => {
    setViewMode(next);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, next);
      } catch {
        // ignore storage errors
      }
      document.cookie = `${VIEW_MODE_STORAGE_KEY}=${next}; path=/; max-age=31536000; samesite=lax`;
    }
  }, []);

  // Breadcrumb trail & validated node id derived directly from the live tree so
  // an orphaned shallow selection (e.g. after switching windows) never filters
  // the timeline to empty under "Todas las obras".
  const selectedPath = useMemo(
    () =>
      selectedNodeId && selectedNodeId !== "quiet"
        ? findNodePath(data.tree, selectedNodeId)
        : null,
    [data.tree, selectedNodeId],
  );
  const selectedNode =
    selectedPath && selectedPath.length > 0 ? selectedPath[selectedPath.length - 1] : null;
  const effectiveNodeId = selectedNode ? selectedNode.id : null;

  // Sync client state whenever server `data` changes (e.g. window switch or refresh).
  useEffect(() => {
    setSelectedNodeId(data.activeNodeId);
  }, [data]);

  useEffect(() => {
    setActiveSheet(resolveInitialSheet(initialSheet, data) ?? null);
  }, [initialSheet, data]);

  useEffect(() => {
    setActorId(filters.actorId ?? null);
    setKindFilter(filters.kind ?? null);
    setOnlyUnreadFilter(Boolean(filters.onlyUnread));
  }, [filters.actorId, filters.kind, filters.onlyUnread]);

  useEffect(() => {
    setVisibleLimit(timelineLimit);
  }, [timelineLimit]);

  // Keep the URL in sync shallowly (without triggering an RSC re-fetch that
  // would advance `now` and drift header vs side-sheet counts mid-interaction).
  // Runs in a parent effect, strictly after child `<Sheet>` pushes its history
  // entry, so opening/closing the sheet preserves clean Back/Forward URLs.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const nextUrl = buildActivityUrl({
      windowDays: data.windowDays,
      nodeId: effectiveNodeId,
      sheet: activeSheet,
      actorId,
      kind: kindFilter,
      onlyUnread: onlyUnreadFilter,
      limit: visibleLimit,
    });
    desiredUrlRef.current = nextUrl;

    const wasSheetOpen = prevSheetRef.current !== null;
    prevSheetRef.current = activeSheet;

    if (!hasInteractedRef.current) return;

    const onSheetEntry =
      (window.history.state as { sheet?: boolean } | null)?.sheet === true;
    if (wasSheetOpen && activeSheet === null && onSheetEntry) {
      // `<Sheet>`'s release() is about to call `history.back()` to pop the sheet
      // history entry. Leave the sheet entry's URL intact so browser Forward can
      // reopen it, and reconcile the landed entry in the `popstate` listener.
      closingSheetBackRef.current = true;
      return;
    }

    const current = `${window.location.pathname}${window.location.search}`;
    if (current !== nextUrl) {
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [
    data.windowDays,
    effectiveNodeId,
    activeSheet,
    actorId,
    kindFilter,
    onlyUnreadFilter,
    visibleLimit,
  ]);

  // Reconcile `activeSheet` and `selectedNodeId` on browser Back/Forward (and
  // after `<Sheet>` pops its history entry when closing a deep-linked `?sheet=`).
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPopState = () => {
      if (closingSheetBackRef.current) {
        closingSheetBackRef.current = false;
        const desired = desiredUrlRef.current;
        const landed = `${window.location.pathname}${window.location.search}`;
        if (desired && landed !== desired) {
          window.history.replaceState(window.history.state, "", desired);
        }
        return;
      }

      const params = new URLSearchParams(window.location.search);
      const onSheetEntry =
        (window.history.state as { sheet?: boolean } | null)?.sheet === true;

      if (activeSheetRef.current !== null && !onSheetEntry) {
        // User pressed Back off a sheet entry; close it even if the underlying
        // deep-linked entry still carried `?sheet=`.
        hasInteractedRef.current = true;
        setActiveSheet(null);
        setSelectedEntry(null);
      } else {
        const parsedSheet = parseSheetKind(params.get("sheet") ?? undefined);
        const gated = resolveInitialSheet(parsedSheet, data) ?? null;
        setActiveSheet(gated);
        if (gated) setSelectedEntry(null);
      }

      const rawNode = params.get("node")?.trim() || null;
      const nextNode =
        rawNode && rawNode !== "quiet" && findNodePath(data.tree, rawNode) ? rawNode : null;
      setSelectedNodeId(nextNode);
    };

    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [data]);

  const handleSelectNode = useCallback((nextNodeId: string | null) => {
    if (nextNodeId === "quiet") return;
    hasInteractedRef.current = true;
    setSelectedNodeId(nextNodeId);
    setVisibleLimit(TIMELINE_INITIAL_LIMIT);
  }, []);

  const handleOpenStatSheet = useCallback((sheet: ActivitySheetKind) => {
    hasInteractedRef.current = true;
    setSelectedEntry(null);
    setActiveSheet(sheet);
  }, []);

  const handleCloseSheet = useCallback(() => {
    hasInteractedRef.current = true;
    setActiveSheet(null);
    setSelectedEntry(null);
  }, []);

  const handleOpenEntrySheet = useCallback((entry: ActivityTimelineEntry) => {
    hasInteractedRef.current = true;
    setActiveSheet(null);
    setSelectedEntry(entry);
  }, []);

  const handleToggleActor = useCallback(
    (nextActorId: string | null) => {
      hasInteractedRef.current = true;
      const resolved = actorId === nextActorId ? null : nextActorId;
      setActorId(resolved);
      setVisibleLimit(TIMELINE_INITIAL_LIMIT);
    },
    [actorId],
  );

  const handleClearFilters = useCallback(() => {
    hasInteractedRef.current = true;
    setActorId(null);
    setKindFilter(null);
    setOnlyUnreadFilter(false);
    setVisibleLimit(TIMELINE_INITIAL_LIMIT);
  }, []);

  const handleLoadMore = useCallback(() => {
    hasInteractedRef.current = true;
    setVisibleLimit((prev) => prev + TIMELINE_LIMIT_STEP);
  }, []);

  // Movements scoped to the validated selected tree node.
  const nodeScopedMovements = useMemo(() => {
    if (!effectiveNodeId) return data.movements;
    return data.movements.filter((m) => nodeMatches(m, effectiveNodeId));
  }, [data.movements, effectiveNodeId]);

  // Participant chips derived from the current tree scope (keeping active actor chip visible).
  const scopedParticipants = useMemo(() => {
    const map = new Map<
      string,
      { actorId: string; name: string; role: Role | null; count: number }
    >();
    for (const m of nodeScopedMovements) {
      if (!m.actorId || !m.actorName) continue;
      const existing = map.get(m.actorId);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(m.actorId, {
          actorId: m.actorId,
          name: m.actorName,
          role: m.actorRole,
          count: 1,
        });
      }
    }
    if (actorId && !map.has(actorId)) {
      const globalActor = data.actors.find((a) => a.id === actorId);
      if (globalActor) {
        map.set(actorId, {
          actorId: globalActor.id,
          name: globalActor.name,
          role: globalActor.role,
          count: 0,
        });
      }
    }
    return [...map.values()].sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.name.localeCompare(b.name);
    });
  }, [nodeScopedMovements, actorId, data.actors]);

  // Final filtered timeline movements.
  const filteredTimeline = useMemo(() => {
    let list = nodeScopedMovements;
    if (actorId) list = list.filter((m) => m.actorId === actorId);
    if (kindFilter) list = list.filter((m) => m.kind === kindFilter);
    if (onlyUnreadFilter) list = list.filter((m) => m.unread);
    return list;
  }, [nodeScopedMovements, actorId, kindFilter, onlyUnreadFilter]);

  const collapsedTimeline = useMemo(
    () => collapseConsecutiveMovements(filteredTimeline),
    [filteredTimeline],
  );
  const visibleEntries = useMemo(
    () => collapsedTimeline.slice(0, visibleLimit),
    [collapsedTimeline, visibleLimit],
  );
  const hasMore = collapsedTimeline.length > visibleEntries.length;
  const dayGroups = useMemo(() => groupTimelineEntriesByDay(visibleEntries), [visibleEntries]);

  const hasSecondaryFilters = Boolean(actorId || kindFilter || onlyUnreadFilter);

  // Single source of truth for header stat figures and side sheet items.
  const statCounts = useMemo(
    () => computeStatCounts(data.movements),
    [data.movements],
  );

  const statSheetGroups = useMemo(
    () =>
      activeSheet
        ? buildStatSheetGroups(data.movements, activeSheet)
        : { total: 0, groups: [] },
    [activeSheet, data.movements],
  );

  const windowSegments = ACTIVITY_WINDOWS.map((days) => ({
    value: String(days),
    label: A.windowShort.replace("{days}", String(days)),
    href: buildActivityUrl({
      windowDays: days,
      nodeId: effectiveNodeId,
      sheet: activeSheet,
      actorId,
      kind: kindFilter,
      onlyUnread: onlyUnreadFilter,
    }),
  }));

  const activeSheetTruncated = activeSheet
    ? activeSheet === "unread"
      ? data.truncated.any
      : data.truncated.byKind[activeSheet]
    : false;

  const sheetOpen = Boolean(activeSheet || selectedEntry);
  const sheetTitle = activeSheet
    ? sheetTitleFor(activeSheet, A)
    : selectedEntry
      ? selectedEntry.type === "group"
        ? groupedSummaryText(selectedEntry, A)
        : movementTitleText(selectedEntry.movement, A)
      : "";
  const sheetSubtitle = activeSheet
    ? A.sheetSubtitleCount
        .replace(
          "{count}",
          activeSheetTruncated ? `${statSheetGroups.total}+` : String(statSheetGroups.total),
        )
        .replace("{days}", String(data.windowDays))
    : selectedEntry
      ? selectedEntry.type === "group"
        ? `${selectedEntry.projectName} · ${A.sheetGroupTitle.replace("{count}", String(selectedEntry.count))}`
        : `${A.events[selectedEntry.movement.eventType]} · ${selectedEntry.movement.projectName}`
      : undefined;

  return (
    <div className="reveal">
      <header className="activity-compact-head">
        <div className="activity-compact-main">
          <h1 className="activity-compact-title">{A.title}</h1>
          {data.totalSites > 0 && (
            <ActivityStatLine
              counts={statCounts}
              truncated={data.truncated}
              activeSheet={activeSheet}
              onOpenSheet={handleOpenStatSheet}
              t={A}
            />
          )}
        </div>

        <div className="activity-compact-actions">
          <SegmentedControl
            items={windowSegments}
            value={String(data.windowDays)}
            ariaLabel={A.windowLabel}
          />
          {statCounts.unread > 0 && (
            <form action={markAllSitesSeen}>
              <SubmitButton className="btn btn-ghost btn-sm">
                <Check size={14} />
                <span>{A.markAllSeen}</span>
              </SubmitButton>
            </form>
          )}
        </div>
      </header>

      <HomeTabs
        ariaLabel={A.tabsLabel}
        labels={{ activity: A.tabActivity, sites: A.tabSites }}
        unreadCount={statCounts.unread}
        sitesCount={data.totalSites}
      />

      {data.totalSites === 0 ? (
        <div className="mt-5">
          <EmptyState
            icon={<Folder size={18} />}
            title={A.emptyNoSitesTitle}
            hint={A.emptyNoSitesHint}
            action={{ href: "/app/obras", label: A.emptyNoSitesAction }}
          />
        </div>
      ) : (
        <>
          <div className="activity-view-bar">
            <SegmentedControl<ActivityTreeViewMode>
              ariaLabel={A.viewModeLabel}
              value={viewMode}
              onChange={handleChangeViewMode}
              items={[
                {
                  value: "tree",
                  label: (
                    <span className="activity-view-switch-item">
                      <TreeDiagram size={14} />
                      <span>{A.viewModeTree}</span>
                    </span>
                  ),
                },
                {
                  value: "folders",
                  label: (
                    <span className="activity-view-switch-item">
                      <Folder size={14} />
                      <span>{A.viewModeFolders}</span>
                    </span>
                  ),
                },
              ]}
            />
          </div>

          <div
            className={
              viewMode === "tree" ? "activity-diagram-stack" : "activity-explorer-grid"
            }
          >
            {viewMode === "tree" ? (
              <ActivityTreeDiagram
                key={data.windowDays}
                tree={data.tree}
                selectedNodeId={effectiveNodeId}
                onSelectNode={handleSelectNode}
                totalUnread={statCounts.unread}
                totalMovements={data.movements.length}
                t={A}
              />
            ) : (
              <ActivityTree
                tree={data.tree}
                selectedNodeId={effectiveNodeId}
                onSelectNode={handleSelectNode}
                totalUnread={statCounts.unread}
                now={data.now}
                lang={lang}
                t={A}
              />
            )}

            {/* Secondary: Scoped Chronological Timeline */}
            <section
              id="cronologia"
              className="activity-timeline-column"
              aria-labelledby="activity-timeline-heading"
            >
            <div className="activity-breadcrumb-bar">
              <nav aria-label={A.breadcrumbLabel} className="activity-breadcrumb">
                <button
                  type="button"
                  className={`activity-crumb${!selectedNode ? " is-current" : ""}`}
                  aria-current={!selectedNode ? "location" : undefined}
                  onClick={() => handleSelectNode(null)}
                >
                  {A.breadcrumbAll}
                </button>
                {selectedPath &&
                  selectedPath.map((node, i) => {
                    const isLast = i === selectedPath.length - 1;
                    if (node.kind === "quiet-group") {
                      return (
                        <Fragment key={node.id}>
                          <span className="activity-crumb-sep" aria-hidden="true">
                            /
                          </span>
                          <span className="activity-crumb is-static">
                            {localizedNodeName(node, A)}
                          </span>
                        </Fragment>
                      );
                    }
                    return (
                      <Fragment key={node.id}>
                        <span className="activity-crumb-sep" aria-hidden="true">
                          /
                        </span>
                        <button
                          type="button"
                          className={`activity-crumb${isLast ? " is-current" : ""}`}
                          aria-current={isLast ? "location" : undefined}
                          onClick={() => handleSelectNode(node.id)}
                        >
                          {localizedNodeName(node, A)}
                        </button>
                      </Fragment>
                    );
                  })}
              </nav>

              <div className="activity-breadcrumb-right">
                <span className="page-count-pill tabular">{filteredTimeline.length}</span>
                {selectedNode && (
                  <Link href={selectedNode.href} className="activity-crumb-open mono">
                    <span>{A.openDestination}</span>
                    <ExternalLink size={12} />
                  </Link>
                )}
              </div>
            </div>

            <h2 id="activity-timeline-heading" className="sr-only">
              {A.sectionTimeline}
            </h2>

            {(scopedParticipants.length > 0 || hasSecondaryFilters) && (
              <div className="activity-chips-bar" role="group" aria-label={A.participantsLabel}>
                {scopedParticipants.length > 0 && (
                  <>
                    <button
                      type="button"
                      className={`activity-chip${!actorId ? " is-active" : ""}`}
                      aria-pressed={!actorId}
                      onClick={() => handleToggleActor(null)}
                    >
                      <span>{A.participantsAll}</span>
                    </button>
                    {scopedParticipants.slice(0, 10).map((p) => {
                      const active = actorId === p.actorId;
                      return (
                        <button
                          key={p.actorId}
                          type="button"
                          className={`activity-chip${active ? " is-active" : ""}`}
                          aria-pressed={active}
                          onClick={() => handleToggleActor(p.actorId)}
                        >
                          <span
                            className={`activity-chip-dot ${roleAvatarClass(p.role)}`}
                            aria-hidden="true"
                          >
                            {initialsOf(p.name)}
                          </span>
                          <span className="activity-chip-name">{p.name}</span>
                          <span className="activity-chip-count mono tabular">{p.count}</span>
                        </button>
                      );
                    })}
                  </>
                )}

                {kindFilter && (
                  <button
                    type="button"
                    className="activity-chip is-filter-pill"
                    aria-label={t.ui.removeItem.replace("{name}", A.kinds[kindFilter])}
                    onClick={() => {
                      hasInteractedRef.current = true;
                      setKindFilter(null);
                    }}
                  >
                    <span>{A.kinds[kindFilter]}</span>
                    <X size={11} aria-hidden="true" />
                  </button>
                )}

                {onlyUnreadFilter && (
                  <button
                    type="button"
                    className="activity-chip is-filter-pill"
                    aria-label={t.ui.removeItem.replace("{name}", A.filterStatusUnread)}
                    onClick={() => {
                      hasInteractedRef.current = true;
                      setOnlyUnreadFilter(false);
                    }}
                  >
                    <span>{A.filterStatusUnread}</span>
                    <X size={11} aria-hidden="true" />
                  </button>
                )}

                {hasSecondaryFilters && (
                  <button
                    type="button"
                    className="activity-chip-clear mono"
                    onClick={handleClearFilters}
                  >
                    {A.filterClear}
                  </button>
                )}
              </div>
            )}

            {filteredTimeline.length === 0 ? (
              hasSecondaryFilters ? (
                <EmptyState
                  icon={<Filter size={18} />}
                  title={A.emptyFilteredTitle}
                  hint={A.emptyFilteredHint}
                  action={
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={handleClearFilters}
                    >
                      {A.filterClear}
                    </button>
                  }
                />
              ) : selectedNode ? (
                <EmptyState
                  icon={<Activity size={18} />}
                  title={A.siteNoMovement}
                  hint={A.emptyWindowHint}
                  action={{ href: selectedNode.href, label: A.openDestination }}
                />
              ) : (
                <EmptyState
                  icon={<Activity size={18} />}
                  title={A.emptyWindowTitle.replace("{days}", String(data.windowDays))}
                  hint={A.emptyWindowHint}
                  action={
                    data.windowDays < 30
                      ? {
                          href: buildActivityUrl({ windowDays: 30 }),
                          label: A.emptyWindowWiden,
                        }
                      : { href: "/app/obras", label: A.viewAllSites }
                  }
                />
              )
            ) : (
              <>
                <div className="activity-day-groups">
                  {dayGroups.map((group) => (
                    <div key={group.dayKey} className="activity-day-group">
                      <h3 className="activity-day-heading mono">
                        {dayHeading(group.dayKey, data.now, lang, A)}
                      </h3>
                      <div className="inbox-list">
                        {group.entries.map((entry) => {
                          if (entry.type === "group") {
                            const samplePath = movementTreePath(entry.items[0], A);
                            return (
                              <article
                                key={entry.id}
                                className={`activity-row is-grouped is-interactive${entry.unread ? " is-unread" : ""}`}
                                onClick={() => handleOpenEntrySheet(entry)}
                              >
                                <span
                                  className={`activity-row-icon is-${entry.kind}`}
                                  aria-hidden="true"
                                >
                                  {kindIcon(entry.kind)}
                                </span>
                                <div className="activity-row-main">
                                  <div className="activity-row-head">
                                    <span className={`activity-event-tag is-${entry.kind}`}>
                                      {A.events[entry.eventType]}
                                    </span>
                                    <span className="activity-group-count mono tabular">
                                      ×{entry.count}
                                    </span>
                                    {entry.unread && (
                                      <span className="activity-unread-tag">{A.unreadBadge}</span>
                                    )}
                                    <Link
                                      href={entry.href}
                                      className="activity-row-open mono"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <span>{A.openDestination}</span>
                                      <ExternalLink size={11} />
                                    </Link>
                                  </div>

                                  <div className="activity-row-title-line">
                                    <button
                                      type="button"
                                      className="activity-row-trigger"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleOpenEntrySheet(entry);
                                      }}
                                    >
                                      {groupedSummaryText(entry, A)}
                                    </button>
                                  </div>

                                  <div className="activity-row-path mono">{samplePath}</div>

                                  <div className="activity-row-meta mono">
                                    <span className="nowrap">
                                      {formatTimestamp(entry.occurredAt, lang, data.now)}
                                    </span>
                                    <span>·</span>
                                    <span>{A.groupExpand.replace("{count}", String(entry.count))}</span>
                                  </div>
                                </div>
                              </article>
                            );
                          }

                          const m = entry.movement;
                          const catLabel = m.meta?.category
                            ? t.composer.categories[m.meta.category]
                            : null;
                          const docKindLabel = m.meta?.documentKind
                            ? A.docKinds[m.meta.documentKind]
                            : null;
                          const attCount = m.meta?.attachmentCount ?? 0;
                          const attLabel =
                            attCount === 1
                              ? t.ui.attachmentCountOne
                              : attCount > 1
                                ? t.ui.attachmentsCount.replace("{n}", String(attCount))
                                : null;
                          const treePath = movementTreePath(m, A);

                          return (
                            <article
                              key={m.id}
                              className={`activity-row is-interactive${m.unread ? " is-unread" : ""}`}
                              onClick={() => handleOpenEntrySheet(entry)}
                            >
                              <span
                                className={`activity-row-icon is-${m.kind}`}
                                aria-hidden="true"
                              >
                                {kindIcon(m.kind)}
                              </span>
                              <div className="activity-row-main">
                                <div className="activity-row-head">
                                  <span className={`activity-event-tag is-${m.kind}`}>
                                    {A.events[m.eventType]}
                                  </span>
                                  {m.meta?.severity && m.eventType.endsWith(".opened") && (
                                    <SeverityMarker
                                      severity={m.meta.severity}
                                      t={t.severity}
                                    />
                                  )}
                                  {catLabel && (
                                    <span className="activity-meta-chip mono">{catLabel}</span>
                                  )}
                                  {docKindLabel && (
                                    <span className="activity-meta-chip mono">{docKindLabel}</span>
                                  )}
                                  {m.unread && (
                                    <span className="activity-unread-tag">{A.unreadBadge}</span>
                                  )}
                                  <Link
                                    href={m.href}
                                    className="activity-row-open mono"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <span>{A.openDestination}</span>
                                    <ExternalLink size={11} />
                                  </Link>
                                </div>

                                <div className="activity-row-title-line">
                                  <button
                                    type="button"
                                    className="activity-row-trigger"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleOpenEntrySheet(entry);
                                    }}
                                  >
                                    {movementTitleText(m, A)}
                                  </button>
                                  {m.subtitle && (
                                    <span className="activity-row-subtitle mono">
                                      {m.subtitle}
                                    </span>
                                  )}
                                </div>

                                <div className="activity-row-path mono">{treePath}</div>

                                <div className="activity-row-meta mono">
                                  {m.actorName && (
                                    <span className="activity-row-actor">
                                      {m.actorName}
                                      {m.actorRole ? ` (${roleLabel(m.actorRole, lang)})` : ""}
                                    </span>
                                  )}
                                  {attLabel && <span>{attLabel}</span>}
                                  <span className="nowrap">
                                    {formatTimestamp(m.occurredAt, lang, data.now)}
                                  </span>
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                {hasMore && (
                  <div className="activity-load-more">
                    <span className="mono text-xs text-[var(--steel)] tabular">
                      {A.showingCount
                        .replace("{shown}", String(visibleEntries.length))
                        .replace("{total}", String(collapsedTimeline.length))}
                    </span>
                    <button
                      type="button"
                      onClick={handleLoadMore}
                      className="btn btn-ghost btn-sm"
                    >
                      {A.loadMore}
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
          </div>
        </>
      )}

      {/* Side Sheet: header stat figures OR timeline entry detail */}
      <Sheet
        open={sheetOpen}
        title={sheetTitle}
        subtitle={sheetSubtitle}
        size="md"
        wrapTitle
        onClose={handleCloseSheet}
        closeLabel={t.sheet.close}
      >
        {activeSheet ? (
          statSheetGroups.groups.length === 0 ? (
            <p className="activity-sheet-empty">{A.sheetEmpty}</p>
          ) : (
            <div className="activity-sheet-groups">
              {statSheetGroups.groups.map((grp) => (
                <section key={grp.projectId} className="activity-sheet-group">
                  <header className="activity-sheet-group-head">
                    <Link
                      href={`/app/projects/${grp.projectId}`}
                      className="activity-sheet-obra-link"
                    >
                      {grp.projectName}
                    </Link>
                    <span className="page-count-pill tabular">{grp.items.length}</span>
                  </header>
                  <ul className="activity-sheet-list">
                    {grp.items.map((m) => (
                      <li key={m.id} className={`activity-sheet-item${m.unread ? " is-unread" : ""}`}>
                        <Link href={m.href} className="activity-sheet-item-link">
                          <span className="activity-sheet-item-top">
                            <span className={`activity-event-tag is-${m.kind}`}>
                              {A.events[m.eventType]}
                            </span>
                            {m.unread && (
                              <span className="activity-unread-tag">{A.unreadBadge}</span>
                            )}
                            <span className="activity-sheet-item-time mono nowrap">
                              {formatTimestamp(m.occurredAt, lang, data.now)}
                            </span>
                          </span>
                          <span className="activity-sheet-item-title">
                            {movementTitleText(m, A)}
                          </span>
                          <span className="activity-sheet-item-path mono">
                            {movementTreePath(m, A)}
                          </span>
                          {m.actorName && (
                            <span className="activity-sheet-item-actor mono">
                              {m.actorName}
                              {m.actorRole ? ` (${roleLabel(m.actorRole, lang)})` : ""}
                            </span>
                          )}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )
        ) : selectedEntry ? (
          selectedEntry.type === "single" ? (
            <div className="activity-detail-sheet">
              <div className="activity-detail-badges">
                <span className={`activity-event-tag is-${selectedEntry.movement.kind}`}>
                  {A.events[selectedEntry.movement.eventType]}
                </span>
                {selectedEntry.movement.unread && (
                  <span className="activity-unread-tag">{A.unreadBadge}</span>
                )}
                {selectedEntry.movement.meta?.category && (
                  <span className="activity-meta-chip mono">
                    {t.composer.categories[selectedEntry.movement.meta.category]}
                  </span>
                )}
                {selectedEntry.movement.meta?.documentKind && (
                  <span className="activity-meta-chip mono">
                    {A.docKinds[selectedEntry.movement.meta.documentKind]}
                  </span>
                )}
                {selectedEntry.movement.meta?.severity &&
                  selectedEntry.movement.eventType.endsWith(".opened") && (
                    <SeverityMarker
                      severity={selectedEntry.movement.meta.severity}
                      t={t.severity}
                    />
                  )}
              </div>

              {selectedEntry.movement.subtitle && (
                <p className="activity-detail-subtitle mono">{selectedEntry.movement.subtitle}</p>
              )}

              <dl className="activity-detail-dl">
                <div className="activity-detail-row">
                  <dt className="mono">{A.sheetLocationLabel}</dt>
                  <dd className="mono">{movementTreePath(selectedEntry.movement, A)}</dd>
                </div>
                <div className="activity-detail-row">
                  <dt className="mono">{A.sheetActorLabel}</dt>
                  <dd>
                    {selectedEntry.movement.actorName
                      ? `${selectedEntry.movement.actorName}${selectedEntry.movement.actorRole ? ` (${roleLabel(selectedEntry.movement.actorRole, lang)})` : ""}`
                      : A.sheetSystemActor}
                  </dd>
                </div>
                <div className="activity-detail-row">
                  <dt className="mono">{A.sheetWhenLabel}</dt>
                  <dd className="mono">
                    {formatTimestamp(selectedEntry.movement.occurredAt, lang, data.now)} ·{" "}
                    {formatRecordTime(selectedEntry.movement.occurredAt, lang)}
                  </dd>
                </div>
              </dl>

              <div className="activity-detail-actions">
                <Link href={selectedEntry.movement.href} className="btn btn-ink">
                  <span>{A.sheetOpenTarget}</span>
                  <ExternalLink size={14} />
                </Link>
              </div>
            </div>
          ) : (
            <div className="activity-detail-sheet">
              <div className="activity-detail-actions">
                <Link href={selectedEntry.href} className="btn btn-ink">
                  <span>{A.sheetOpenTarget}</span>
                  <ExternalLink size={14} />
                </Link>
              </div>
              <ul className="activity-sheet-list">
                {selectedEntry.items.map((item) => (
                  <li key={item.id} className={`activity-sheet-item${item.unread ? " is-unread" : ""}`}>
                    <Link href={item.href} className="activity-sheet-item-link">
                      <span className="activity-sheet-item-top">
                        <span className="activity-sheet-item-title">
                          {movementTitleText(item, A)}
                        </span>
                        <span className="activity-sheet-item-time mono nowrap">
                          {formatTimestamp(item.occurredAt, lang, data.now)}
                        </span>
                      </span>
                      <span className="activity-sheet-item-path mono">
                        {movementTreePath(item, A)}
                      </span>
                      {item.subtitle && (
                        <span className="activity-sheet-item-actor mono">{item.subtitle}</span>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )
        ) : null}
      </Sheet>
    </div>
  );
}
