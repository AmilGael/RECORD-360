import { projectTabHref } from "@/lib/project/tabs";
import { zonedDate } from "@/lib/time/zone";
import { buildActivityTree, findNodePath, nodeMatches, normalizeActivityLinks } from "./tree";
import {
  ACTIVITY_KINDS,
  ACTIVITY_SHEET_KINDS,
  DEFAULT_ACTIVITY_WINDOW,
  type AccessibleProjectRef,
  type ActivityDashboardData,
  type ActivityDayGroup,
  type ActivityFilters,
  type ActivityKind,
  type ActivityMovement,
  type ActivitySheetKind,
  type ActivitySummaryCounts,
  type ActivityTimelineDayGroup,
  type ActivityTimelineEntry,
  type ActivityTruncatedFlags,
  type ActivityWindowDays,
  type ActorInfo,
  type KindCountMap,
  type ParticipantActivitySummary,
  type RawActivityMovement,
  type SiteActivitySummary,
} from "./types";

const DAY_MS = 86_400_000;

export const TIMELINE_INITIAL_LIMIT = 50;
export const TIMELINE_LIMIT_STEP = 50;
export const TIMELINE_MAX_LIMIT = 500;
export const DEFAULT_COLLAPSE_GAP_MS = 15 * 60_000;
export const DEFAULT_COLLAPSE_SPAN_MS = 60 * 60_000;

export function emptyKindCounts(): KindCountMap {
  return {
    registro: 0,
    solicitud: 0,
    documento: 0,
    informe: 0,
    firma: 0,
    estructura: 0,
  };
}

export function emptyTruncatedFlags(): ActivityTruncatedFlags {
  return {
    any: false,
    byKind: {
      registro: false,
      solicitud: false,
      documento: false,
      informe: false,
      firma: false,
      estructura: false,
    },
  };
}

/**
 * Derive the calendar day before `isoDay` ("YYYY-MM-DD") using UTC date
 * arithmetic so DST transitions in local timezones never repeat or skip a day.
 */
export function previousCalendarDay(isoDay: string): string {
  const [y, m, d] = isoDay.split("-").map(Number);
  const prev = new Date(Date.UTC(y, m - 1, d - 1));
  const py = prev.getUTCFullYear();
  const pm = String(prev.getUTCMonth() + 1).padStart(2, "0");
  const pd = String(prev.getUTCDate()).padStart(2, "0");
  return `${py}-${pm}-${pd}`;
}

/**
 * Gate deep-linked `?sheet=<kind>` so direct navigation never opens an empty
 * side sheet when the user has zero sites or zero matching movements.
 */
export function resolveInitialSheet(
  rawSheet: ActivitySheetKind | undefined,
  data: Pick<ActivityDashboardData, "totalSites" | "movements">,
): ActivitySheetKind | undefined {
  if (!rawSheet || data.totalSites === 0) return undefined;
  const counts = computeStatCounts(data.movements);
  return counts[rawSheet] > 0 ? rawSheet : undefined;
}

export function parseWindowDays(raw: string | undefined): ActivityWindowDays {
  if (!raw) return DEFAULT_ACTIVITY_WINDOW;
  const cleaned = raw.trim().toLowerCase().replace(/d$/, "");
  if (cleaned === "7") return 7;
  if (cleaned === "14") return 14;
  if (cleaned === "30") return 30;
  return DEFAULT_ACTIVITY_WINDOW;
}

export function parseActivityKind(raw: string | undefined): ActivityKind | undefined {
  if (!raw) return undefined;
  return (ACTIVITY_KINDS as readonly string[]).includes(raw) ? (raw as ActivityKind) : undefined;
}

export function parseSheetKind(raw: string | undefined): ActivitySheetKind | undefined {
  if (!raw) return undefined;
  return (ACTIVITY_SHEET_KINDS as readonly string[]).includes(raw)
    ? (raw as ActivitySheetKind)
    : undefined;
}

export function parseTimelineLimit(raw: string | undefined): number {
  if (!raw) return TIMELINE_INITIAL_LIMIT;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= TIMELINE_INITIAL_LIMIT) {
    return TIMELINE_INITIAL_LIMIT;
  }
  return Math.min(parsed, TIMELINE_MAX_LIMIT);
}

export function windowStartDate(now: Date, windowDays: ActivityWindowDays): Date {
  return new Date(now.getTime() - windowDays * DAY_MS);
}

/**
 * Whether a movement is unread for `viewerId`.
 *
 * Rules:
 * 1. The viewer's own actions are never unread.
 * 2. If the viewer has a `ProjectSeen` cutoff for the site, movements strictly
 *    after `seenAt` are unread.
 * 3. If the viewer has never opened that site yet, movements within the active
 *    dashboard window (`occurredAt >= windowStart`) by other participants count
 *    as unread so first-time counts stay bounded and intelligible.
 */
export function isMovementUnread(
  movement: Pick<RawActivityMovement, "actorId" | "projectId" | "occurredAt">,
  viewerId: string,
  seenByProject: ReadonlyMap<string, Date>,
  windowStart: Date,
): boolean {
  if (movement.actorId && movement.actorId === viewerId) return false;
  const seenAt = seenByProject.get(movement.projectId);
  if (seenAt) return movement.occurredAt.getTime() > seenAt.getTime();
  return movement.occurredAt.getTime() >= windowStart.getTime();
}

export type BuildDashboardInput = {
  projects: AccessibleProjectRef[];
  rawMovements: RawActivityMovement[];
  seenByProject: ReadonlyMap<string, Date>;
  actorsById: ReadonlyMap<string, ActorInfo>;
  viewerId: string;
  windowDays: ActivityWindowDays;
  since: Date;
  now: Date;
  filters?: ActivityFilters;
  truncated?: ActivityTruncatedFlags;
};

/**
 * Pure aggregation of raw domain movements into summary counts, per-site cards,
 * per-participant activity, and a filtered chronological timeline.
 *
 * Defense-in-depth: any movement whose `projectId` is not in `projects` is
 * silently dropped before any count or timeline item is built.
 */
export function buildActivityDashboard(input: BuildDashboardInput): ActivityDashboardData {
  const { projects, rawMovements, seenByProject, actorsById, viewerId, windowDays, since, now } = input;
  const filters = input.filters ?? {};
  const truncated = input.truncated ?? emptyTruncatedFlags();

  const projectMap = new Map<string, AccessibleProjectRef>(projects.map((p) => [p.id, p]));

  const summary: ActivitySummaryCounts = {
    total: 0,
    unread: 0,
    byKind: emptyKindCounts(),
    unreadByKind: emptyKindCounts(),
  };

  const siteAccum = new Map<string, SiteActivitySummary>();
  for (const p of projects) {
    siteAccum.set(p.id, {
      projectId: p.id,
      projectName: p.name,
      coverImageKey: p.coverImageKey,
      seenAt: seenByProject.get(p.id) ?? null,
      totalCount: 0,
      unreadCount: 0,
      byKind: emptyKindCounts(),
      lastMovement: null,
    });
  }

  const participantAccum = new Map<
    string,
    ParticipantActivitySummary & { siteIds: Set<string> }
  >();

  // Filter strictly to accessible projects and enrich.
  const enriched: ActivityMovement[] = [];
  for (const raw of rawMovements) {
    const project = projectMap.get(raw.projectId);
    if (!project) continue;
    if (raw.occurredAt.getTime() < since.getTime()) continue;

    const actor = raw.actorId ? actorsById.get(raw.actorId) : undefined;
    const actorName = actor?.name ?? raw.actorNameFallback ?? null;
    const actorRole = actor?.role ?? raw.actorRoleFallback ?? null;
    const unread = isMovementUnread(raw, viewerId, seenByProject, since);

    enriched.push({
      ...raw,
      projectName: project.name,
      actorName,
      actorRole,
      unread,
    });
  }

  // Chronological newest first; stable tiebreak on id.
  enriched.sort((a, b) => {
    const diff = b.occurredAt.getTime() - a.occurredAt.getTime();
    if (diff !== 0) return diff;
    return b.id.localeCompare(a.id);
  });

  // Normalize terse solicitud links once so buildActivityTree and nodeMatches always agree.
  const normalizedMovements = normalizeActivityLinks(enriched);

  for (const m of normalizedMovements) {
    summary.total += 1;
    summary.byKind[m.kind] += 1;
    if (m.unread) {
      summary.unread += 1;
      summary.unreadByKind[m.kind] += 1;
    }

    const site = siteAccum.get(m.projectId)!;
    site.totalCount += 1;
    site.byKind[m.kind] += 1;
    if (m.unread) site.unreadCount += 1;
    if (!site.lastMovement) site.lastMovement = m;

    if (m.actorId && m.actorName) {
      let part = participantAccum.get(m.actorId);
      if (!part) {
        part = {
          actorId: m.actorId,
          name: m.actorName,
          role: m.actorRole,
          totalCount: 0,
          unreadCount: 0,
          siteCount: 0,
          byKind: emptyKindCounts(),
          lastActivityAt: m.occurredAt,
          siteIds: new Set<string>(),
        };
        participantAccum.set(m.actorId, part);
      }
      part.totalCount += 1;
      part.byKind[m.kind] += 1;
      if (m.unread) part.unreadCount += 1;
      part.siteIds.add(m.projectId);
      part.siteCount = part.siteIds.size;
      if (m.occurredAt.getTime() > part.lastActivityAt.getTime()) {
        part.lastActivityAt = m.occurredAt;
      }
    }
  }

  // Sort sites: unread desc, then most recent movement desc, then name asc.
  const sites = [...siteAccum.values()].sort((a, b) => {
    if (b.unreadCount !== a.unreadCount) return b.unreadCount - a.unreadCount;
    const at = a.lastMovement?.occurredAt.getTime() ?? -1;
    const bt = b.lastMovement?.occurredAt.getTime() ?? -1;
    if (bt !== at) return bt - at;
    return a.projectName.localeCompare(b.projectName);
  });

  // Sort participants: total desc, then most recent desc, then name asc.
  const participants: ParticipantActivitySummary[] = [...participantAccum.values()]
    .map((p) => ({
      actorId: p.actorId,
      name: p.name,
      role: p.role,
      totalCount: p.totalCount,
      unreadCount: p.unreadCount,
      siteCount: p.siteCount,
      byKind: p.byKind,
      lastActivityAt: p.lastActivityAt,
    }))
    .sort((a, b) => {
      if (b.totalCount !== a.totalCount) return b.totalCount - a.totalCount;
      const diff = b.lastActivityAt.getTime() - a.lastActivityAt.getTime();
      if (diff !== 0) return diff;
      return a.name.localeCompare(b.name);
    });

  const tree = buildActivityTree(normalizedMovements, projects, { truncated: truncated.any });

  // Validate `?node=` strictly against the user's accessible tree; unknown or
  // inaccessible node IDs are silently ignored (whole-dashboard scope).
  const rawNodeId = filters.nodeId?.trim();
  const validNodePath =
    rawNodeId && rawNodeId !== "quiet" ? findNodePath(tree, rawNodeId) : null;
  const activeNodeId = validNodePath ? rawNodeId! : null;

  // Apply timeline filters (projectId is validated against accessible projects;
  // an inaccessible projectId yields an empty list without leaking existence).
  let timeline = normalizedMovements;
  if (activeNodeId) {
    timeline = timeline.filter((m) => nodeMatches(m, activeNodeId));
  }
  if (filters.projectId) {
    timeline = projectMap.has(filters.projectId)
      ? timeline.filter((m) => m.projectId === filters.projectId)
      : [];
  }
  if (filters.actorId) {
    timeline = timeline.filter((m) => m.actorId === filters.actorId);
  }
  if (filters.kind) {
    timeline = timeline.filter((m) => m.kind === filters.kind);
  }
  if (filters.onlyUnread) {
    timeline = timeline.filter((m) => m.unread);
  }

  const accessibleProjects = [...projects]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => ({ id: p.id, name: p.name }));

  const actors = participants.map((p) => ({ id: p.actorId, name: p.name, role: p.role }));

  return {
    windowDays,
    since,
    now,
    totalSites: projects.length,
    summary,
    truncated,
    sites,
    participants,
    tree,
    activeNodeId,
    movements: normalizedMovements,
    timeline,
    filteredTotal: timeline.length,
    accessibleProjects,
    actors,
  };
}

/**
 * Group chronologically ordered movements by local calendar day ("YYYY-MM-DD")
 * in the app time zone, preserving order within each day.
 */
export function groupMovementsByDay(movements: ActivityMovement[], tz?: string): ActivityDayGroup[] {
  const groups: ActivityDayGroup[] = [];
  const byKey = new Map<string, ActivityDayGroup>();
  for (const m of movements) {
    const dayKey = zonedDate(m.occurredAt, tz);
    let group = byKey.get(dayKey);
    if (!group) {
      group = { dayKey, movements: [] };
      byKey.set(dayKey, group);
      groups.push(group);
    }
    group.movements.push(m);
  }
  return groups;
}

export type CollapseOptions = {
  /** Max gap between two consecutive movements in a run (default 15m). */
  maxGapMs?: number;
  /** Max total span from newest to oldest movement in a run (default 60m). */
  maxSpanMs?: number;
  /** Calendar timezone used to keep collapsed runs within one local day. */
  tz?: string;
};

function groupDestinationHref(items: ActivityMovement[]): string {
  const first = items[0];
  if (items.every((item) => item.href === first.href)) {
    return first.href;
  }
  if (first.kind === "solicitud") {
    return projectTabHref(first.projectId, "solicitudes");
  }
  return `/app/projects/${first.projectId}`;
}

function flushRun(run: ActivityMovement[]): ActivityTimelineEntry {
  const first = run[0];
  if (run.length === 1) {
    return {
      type: "single",
      id: first.id,
      occurredAt: first.occurredAt,
      movement: first,
    };
  }
  const last = run[run.length - 1];
  return {
    type: "group",
    id: `grp:${first.id}:${run.length}`,
    kind: first.kind,
    eventType: first.eventType,
    projectId: first.projectId,
    projectName: first.projectName,
    actorId: first.actorId,
    actorName: first.actorName,
    actorRole: first.actorRole,
    occurredAt: first.occurredAt,
    startedAt: last.occurredAt,
    unread: first.unread,
    count: run.length,
    href: groupDestinationHref(run),
    items: run,
  };
}

/**
 * Collapse consecutive identical movements by the same person on the same site
 * within a short span on the same local calendar day (e.g. 20 consecutive
 * "Archivo subido" by the same user on one site -> one grouped row).
 *
 * Preserves newest-first ordering and keeps read/unread boundaries distinct.
 */
export function collapseConsecutiveMovements(
  movements: ActivityMovement[],
  options: CollapseOptions = {},
): ActivityTimelineEntry[] {
  if (movements.length === 0) return [];
  const maxGapMs = options.maxGapMs ?? DEFAULT_COLLAPSE_GAP_MS;
  const maxSpanMs = options.maxSpanMs ?? DEFAULT_COLLAPSE_SPAN_MS;
  const tz = options.tz;

  const entries: ActivityTimelineEntry[] = [];
  let run: ActivityMovement[] = [movements[0]];
  let runDay = zonedDate(movements[0].occurredAt, tz);

  for (let i = 1; i < movements.length; i += 1) {
    const curr = movements[i];
    const first = run[0];
    const prev = run[run.length - 1];
    const currDay = zonedDate(curr.occurredAt, tz);

    const sameActor =
      prev.actorId === curr.actorId &&
      (prev.actorId !== null || prev.actorName === curr.actorName);
    const sameBucket =
      prev.eventType === curr.eventType &&
      prev.projectId === curr.projectId &&
      sameActor &&
      prev.unread === curr.unread &&
      currDay === runDay;
    const withinGap =
      Math.abs(prev.occurredAt.getTime() - curr.occurredAt.getTime()) <= maxGapMs;
    const withinSpan =
      Math.abs(first.occurredAt.getTime() - curr.occurredAt.getTime()) <= maxSpanMs;

    if (sameBucket && withinGap && withinSpan) {
      run.push(curr);
    } else {
      entries.push(flushRun(run));
      run = [curr];
      runDay = currDay;
    }
  }
  entries.push(flushRun(run));
  return entries;
}

/**
 * Group collapsed timeline entries by local calendar day ("YYYY-MM-DD"),
 * preserving order within each day.
 */
export function groupTimelineEntriesByDay(
  entries: ActivityTimelineEntry[],
  tz?: string,
): ActivityTimelineDayGroup[] {
  const groups: ActivityTimelineDayGroup[] = [];
  const byKey = new Map<string, ActivityTimelineDayGroup>();
  for (const entry of entries) {
    const dayKey = zonedDate(entry.occurredAt, tz);
    let group = byKey.get(dayKey);
    if (!group) {
      group = { dayKey, entries: [] };
      byKey.set(dayKey, group);
      groups.push(group);
    }
    group.entries.push(entry);
  }
  return groups;
}

/**
 * Split sorted site summaries into sites with movement in the window vs quiet
 * sites with zero movement, preserving each group's existing sort order.
 */
export function partitionSitesByActivity(sites: SiteActivitySummary[]): {
  active: SiteActivitySummary[];
  quiet: SiteActivitySummary[];
} {
  const active: SiteActivitySummary[] = [];
  const quiet: SiteActivitySummary[] = [];
  for (const site of sites) {
    if (site.totalCount > 0) active.push(site);
    else quiet.push(site);
  }
  return { active, quiet };
}

export type ActivityStatCounts = Record<ActivitySheetKind, number>;

export type ActivitySheetProjectGroup = {
  projectId: string;
  projectName: string;
  items: ActivityMovement[];
};

export type ActivitySheetData = {
  total: number;
  groups: ActivitySheetProjectGroup[];
};

/**
 * Single source of truth for selecting movements that belong to a header stat
 * figure and its corresponding side sheet.
 */
export function selectSheetMovements(
  movements: readonly ActivityMovement[],
  kind: ActivitySheetKind,
): ActivityMovement[] {
  return movements.filter((m) => (kind === "unread" ? m.unread : m.kind === kind));
}

/**
 * Compute all header stat counts from the exact same `selectSheetMovements`
 * predicate used by the side sheet so header counts and sheet counts never diverge.
 */
export function computeStatCounts(
  movements: readonly ActivityMovement[],
): ActivityStatCounts {
  return {
    unread: selectSheetMovements(movements, "unread").length,
    registro: selectSheetMovements(movements, "registro").length,
    solicitud: selectSheetMovements(movements, "solicitud").length,
    documento: selectSheetMovements(movements, "documento").length,
    firma: selectSheetMovements(movements, "firma").length,
  };
}

/**
 * Group movements for a header stat side sheet by obra using the same
 * `selectSheetMovements` source as the header stat line.
 */
export function buildStatSheetGroups(
  movements: readonly ActivityMovement[],
  kind: ActivitySheetKind,
): ActivitySheetData {
  const matching = selectSheetMovements(movements, kind);
  const byProject = new Map<string, ActivitySheetProjectGroup>();
  for (const m of matching) {
    let grp = byProject.get(m.projectId);
    if (!grp) {
      grp = { projectId: m.projectId, projectName: m.projectName, items: [] };
      byProject.set(m.projectId, grp);
    }
    grp.items.push(m);
  }
  return {
    total: matching.length,
    groups: [...byProject.values()],
  };
}
