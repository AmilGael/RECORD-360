import { Prisma } from "@prisma/client";
import { projectAccessWhere, type SessionUser } from "@/lib/authz/projects";
import { addUtcCalendarDays } from "@/lib/analytics/weeks";
import { prisma } from "@/lib/db";
import { APP_TIME_ZONE, endOfDayUtc, resolveTimeZone, startOfDayUtc, zonedDate } from "@/lib/time/zone";
import { isStalled, lastChange, paceOf, type Pace, type PacePoint } from "./pace";
import { PROGRESS_ENTRY_SQL, parseProgressEntry } from "./text";

/** Chart series keeps the newest points. The dropped ones are the oldest. */
export const POINT_CAP = 100;
export const PACE_LIST = 5;
export const STALLED_CAP = 20;
/** Twelve weeks, today included. */
export const SERIES_DAYS = 84;

const KIND_ORDER = { progress: 0, conclude: 1, reopen: 2 } as const;

export type SeriesKind = keyof typeof KIND_ORDER;

export type SeriesEvent = { at: Date; kind: SeriesKind; pct: number };

export type PartidaClock = {
  id: string;
  name: string;
  segmentId: string | null;
  progressPct: number;
  priorProgressPct: number | null;
  completedAt: Date | null;
  events: SeriesEvent[];
  /** Value held before the first sealed progress sentence, when that sentence parses. */
  firstFrom: { at: Date; from: number } | null;
};

export type DayPoint = { day: string; pct: number };

export type SegmentSeries = { segmentId: string | null; days: DayPoint[]; pace: Pace | null };

export type PaceRow = {
  id: string;
  name: string;
  segmentId: string | null;
  rounded: number;
  unit: "day" | "week";
};

export type ProjectPace = {
  since: string | null;
  obra: DayPoint[];
  obraPace: Pace | null;
  segments: SegmentSeries[];
  fastest: PaceRow[];
  slowest: PaceRow[];
  stalled: { id: string; name: string }[];
  stalledMore: number;
};

export type PartidaProgress = {
  points: { at: string; pct: number }[];
  pace: Pace | null;
  lastChange: { delta: number; days: number } | null;
  since: string | null;
};

export type ProgressClock = { now?: Date; zone?: string };

function clock(opts: ProgressClock): { now: Date; zone: string } {
  return { now: opts.now ?? new Date(), zone: resolveTimeZone(opts.zone ?? APP_TIME_ZONE) };
}

function utcTimestampSql(instant: Date): Prisma.Sql {
  return Prisma.sql`(${instant.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;
}

function parseStoredUtc(iso: string | null): Date | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

function restoredPct(metadata: unknown): number | null {
  if (!metadata || typeof metadata !== "object") return null;
  const value = (metadata as { restoredPct?: unknown }).restoredPct;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 99) return null;
  return value;
}

function sortEvents(events: SeriesEvent[]): SeriesEvent[] {
  return [...events].sort((a, b) => a.at.getTime() - b.at.getTime() || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
}

/** Step value at `t`. Before the first sealed entry the "from" number holds; with no entry at all, the current percent. */
export function valueAt(partida: PartidaClock, t: Date): number {
  const time = t.getTime();
  let concluded = false;
  let pct: number | null = null;
  for (const event of sortEvents(partida.events)) {
    if (event.at.getTime() > time) break;
    if (event.kind === "conclude") {
      concluded = true;
      pct = 100;
    } else if (event.kind === "reopen") {
      concluded = false;
      pct = event.pct;
    } else if (!concluded) {
      pct = event.pct;
    }
  }
  if (concluded) return 100;
  if (pct !== null) return pct;
  if (partida.firstFrom && time < partida.firstFrom.at.getTime()) return partida.firstFrom.from;
  // A concluded partida's current percent is 100. Days before completedAt keep
  // the value it held then (priorProgressPct), not the 100 written at conclusion.
  if (partida.completedAt && time < partida.completedAt.getTime()) return partida.priorProgressPct ?? 0;
  return partida.progressPct;
}

export function seriesDays(now: Date, obraFirst: Date, zone: string): string[] {
  const today = zonedDate(now, zone);
  const first = zonedDate(obraFirst, zone);
  const oldest = addUtcCalendarDays(today, -(SERIES_DAYS - 1));
  const start = first > oldest ? first : oldest;
  if (start > today) return [];
  const days: string[] = [];
  let day = start;
  while (day <= today && days.length < SERIES_DAYS) {
    days.push(day);
    day = addUtcCalendarDays(day, 1);
  }
  return days;
}

function instantOn(day: string, today: string, now: Date, zone: string): Date {
  return day === today ? now : endOfDayUtc(day, zone);
}

export function averageOf(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

export function dailyAverages(partidas: PartidaClock[], days: string[], now: Date, zone: string): DayPoint[] {
  const today = zonedDate(now, zone);
  return days.map((day) => {
    const at = instantOn(day, today, now, zone);
    return { day, pct: averageOf(partidas.map((partida) => valueAt(partida, at))) };
  });
}

function pointsOf(events: SeriesEvent[]): PacePoint[] {
  return sortEvents(events).map((event) => ({ at: event.at, pct: event.pct }));
}

function rankPace(partidas: PartidaClock[], now: Date): { fastest: PaceRow[]; slowest: PaceRow[] } {
  const ranked = partidas.flatMap((partida) => {
    const pace = paceOf(pointsOf(partida.events), now);
    if (!pace) return [];
    return [{
      id: partida.id,
      name: partida.name,
      segmentId: partida.segmentId,
      rounded: pace.rounded,
      unit: pace.unit,
      perDay: pace.perDay,
    }];
  });
  const byName = (a: { name: string; id: string }, b: { name: string; id: string }) =>
    a.name.localeCompare(b.name, "es") || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const fastestFull = [...ranked].sort((a, b) => b.perDay - a.perDay || byName(a, b));
  const fastestIds = new Set(fastestFull.slice(0, PACE_LIST).map((row) => row.id));
  const toRow = (row: { id: string; name: string; segmentId: string | null; rounded: number; unit: "day" | "week" }): PaceRow => ({
    id: row.id, name: row.name, segmentId: row.segmentId, rounded: row.rounded, unit: row.unit,
  });
  return {
    fastest: fastestFull.slice(0, PACE_LIST).map(toRow),
    slowest: ranked.filter((row) => !fastestIds.has(row.id)).sort((a, b) => a.perDay - b.perDay || byName(a, b)).slice(0, PACE_LIST).map(toRow),
  };
}

function stalledRows(partidas: PartidaClock[], now: Date, zone: string): { stalled: { id: string; name: string }[]; stalledMore: number } {
  const rows = partidas
    .filter((partida) => isStalled(partida.progressPct, partida.completedAt, pointsOf(partida.events), now, zone))
    .map((partida) => {
      const latest = pointsOf(partida.events).at(-1)!;
      return { id: partida.id, name: partida.name, at: latest.at.getTime() };
    })
    .sort((a, b) => a.at - b.at || a.name.localeCompare(b.name, "es") || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return {
    stalled: rows.slice(0, STALLED_CAP).map(({ id, name }) => ({ id, name })),
    stalledMore: Math.max(0, rows.length - STALLED_CAP),
  };
}

export function projectSeries(partidas: PartidaClock[], obraFirst: Date, now: Date, zone: string): ProjectPace {
  const days = seriesDays(now, obraFirst, zone);
  const obra = dailyAverages(partidas, days, now, zone);
  const obraPoints = obra.map((point) => ({ at: instantOn(point.day, zonedDate(now, zone), now, zone), pct: point.pct }));
  const segmentIds = [...new Set(partidas.map((partida) => partida.segmentId))];
  const segments = segmentIds.map((segmentId) => {
    const members = partidas.filter((partida) => partida.segmentId === segmentId);
    const series = dailyAverages(members, days, now, zone);
    const points = series.map((point) => ({ at: instantOn(point.day, zonedDate(now, zone), now, zone), pct: point.pct }));
    return { segmentId, days: series, pace: paceOf(points, now) };
  });
  return {
    since: days[0] ?? zonedDate(obraFirst, zone),
    obra,
    obraPace: paceOf(obraPoints, now),
    segments,
    ...rankPace(partidas, now),
    ...stalledRows(partidas, now, zone),
  };
}

type ProgressRow = { partidaId: string; progressPct: number; text: string | null; at: string };
type PatternRow = { partidaId: string; text: string | null; at: string };
type AuditRow = { targetId: string; action: string; metadata: unknown; at: string };

function coverConclusion(events: SeriesEvent[], completedAt: Date | null): SeriesEvent[] {
  if (!completedAt) return events;
  const lastReopen = events.reduce<number | null>((latest, event) => (
    event.kind === "reopen" ? Math.max(latest ?? 0, event.at.getTime()) : latest
  ), null);
  const covered = events.some((event) => event.kind === "conclude" && (lastReopen === null || event.at.getTime() > lastReopen));
  if (covered) return events;
  return [...events, { at: completedAt, kind: "conclude", pct: 100 }];
}

export async function getPartidaProgressHistory(
  user: SessionUser,
  partidaId: string,
  opts: ProgressClock = {},
): Promise<PartidaProgress | null> {
  const { now, zone } = clock(opts);
  const partida = await prisma.partida.findFirst({
    where: { id: partidaId, deletedAt: null, project: projectAccessWhere(user) },
    select: { id: true, completedAt: true },
  });
  if (!partida) return null;

  const [registros, audits] = await Promise.all([
    prisma.registro.findMany({
      where: { partidaId, progressPct: { gte: 0, lte: 99 } },
      orderBy: [{ serverCreatedAt: "desc" }, { id: "desc" }],
      take: POINT_CAP + 1,
      select: { progressPct: true, serverCreatedAt: true },
    }),
    prisma.auditLog.findMany({
      where: { targetType: "Partida", targetId: partidaId, action: { in: ["partida.completed", "partida.reopened"] } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: POINT_CAP + 1,
      select: { action: true, createdAt: true, metadata: true },
    }),
  ]);

  const events: SeriesEvent[] = [
    ...registros.flatMap((row) => (row.progressPct == null ? [] : [{ at: row.serverCreatedAt, kind: "progress" as const, pct: row.progressPct }])),
    ...audits.flatMap((row): SeriesEvent[] => {
      if (row.action === "partida.completed") return [{ at: row.createdAt, kind: "conclude", pct: 100 }];
      const restored = restoredPct(row.metadata);
      return restored == null ? [] : [{ at: row.createdAt, kind: "reopen", pct: restored }];
    }),
  ];
  const ordered = sortEvents(coverConclusion(events, partida.completedAt));
  const capped = ordered.length > POINT_CAP ? ordered.slice(ordered.length - POINT_CAP) : ordered;
  const points = capped.map((event) => ({ at: event.at.toISOString(), pct: event.pct }));
  const pacePoints = capped.map((event) => ({ at: event.at, pct: event.pct }));
  return {
    points,
    pace: paceOf(pacePoints, now),
    lastChange: lastChange(pacePoints, zone),
    since: capped.length ? zonedDate(capped[0].at, zone) : null,
  };
}

async function loadPartidaClocks(projectId: string, seriesStart: Date, now: Date): Promise<{ partidas: PartidaClock[]; obraFirst: Date | null }> {
  const partidas = await prisma.partida.findMany({
    where: { projectId, deletedAt: null },
    select: { id: true, name: true, segmentId: true, progressPct: true, priorProgressPct: true, completedAt: true },
    orderBy: { id: "asc" },
  });
  if (partidas.length === 0) return { partidas: [], obraFirst: null };
  const ids = partidas.map((partida) => partida.id);

  const [patterns, inWindow, tips, auditsIn, auditTips] = await Promise.all([
    prisma.$queryRaw<PatternRow[]>(Prisma.sql`
      SELECT DISTINCT ON (r."partidaId")
        r."partidaId" AS "partidaId",
        r.text,
        to_char(r."serverCreatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at
      FROM "Registro" r
      WHERE r."partidaId" IN (${Prisma.join(ids)})
        AND r."category" IS NULL
        AND r."progressPct" BETWEEN 0 AND 99
        AND r.text ~ ${PROGRESS_ENTRY_SQL}
      ORDER BY r."partidaId", r."serverCreatedAt" ASC, r.id ASC
    `),
    prisma.$queryRaw<ProgressRow[]>(Prisma.sql`
      SELECT r."partidaId" AS "partidaId", r."progressPct" AS "progressPct", r.text,
        to_char(r."serverCreatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at
      FROM "Registro" r
      WHERE r."partidaId" IN (${Prisma.join(ids)})
        AND r."progressPct" BETWEEN 0 AND 99
        AND r."serverCreatedAt" >= ${utcTimestampSql(seriesStart)}
        AND r."serverCreatedAt" <= ${utcTimestampSql(now)}
    `),
    prisma.$queryRaw<ProgressRow[]>(Prisma.sql`
      SELECT DISTINCT ON (r."partidaId")
        r."partidaId" AS "partidaId", r."progressPct" AS "progressPct", r.text,
        to_char(r."serverCreatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at
      FROM "Registro" r
      WHERE r."partidaId" IN (${Prisma.join(ids)})
        AND r."progressPct" BETWEEN 0 AND 99
        AND r."serverCreatedAt" < ${utcTimestampSql(seriesStart)}
      ORDER BY r."partidaId", r."serverCreatedAt" DESC, r.id DESC
    `),
    prisma.$queryRaw<AuditRow[]>(Prisma.sql`
      SELECT "targetId", action, metadata,
        to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at
      FROM "AuditLog"
      WHERE "targetType" = 'Partida'
        AND "targetId" IN (${Prisma.join(ids)})
        AND action IN ('partida.completed', 'partida.reopened')
        AND "createdAt" >= ${utcTimestampSql(seriesStart)}
        AND "createdAt" <= ${utcTimestampSql(now)}
    `),
    prisma.$queryRaw<AuditRow[]>(Prisma.sql`
      SELECT DISTINCT ON ("targetId")
        "targetId", action, metadata,
        to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at
      FROM "AuditLog"
      WHERE "targetType" = 'Partida'
        AND "targetId" IN (${Prisma.join(ids)})
        AND action IN ('partida.completed', 'partida.reopened')
        AND "createdAt" < ${utcTimestampSql(seriesStart)}
      ORDER BY "targetId", "createdAt" DESC, id DESC
    `),
  ]);

  const firstByPartida = new Map<string, { at: Date; from: number }>();
  let obraFirst: Date | null = null;
  for (const row of patterns) {
    const at = parseStoredUtc(row.at);
    const parsed = parseProgressEntry(row.text);
    if (!at || !parsed) continue;
    firstByPartida.set(row.partidaId, { at, from: parsed.from });
    if (!obraFirst || at.getTime() < obraFirst.getTime()) obraFirst = at;
  }

  const eventsByPartida = new Map<string, SeriesEvent[]>();
  const add = (partidaId: string, event: SeriesEvent) => {
    const list = eventsByPartida.get(partidaId);
    if (list) list.push(event);
    else eventsByPartida.set(partidaId, [event]);
  };
  for (const row of [...tips, ...inWindow]) {
    const at = parseStoredUtc(row.at);
    if (!at) continue;
    add(row.partidaId, { at, kind: "progress", pct: Number(row.progressPct) });
  }
  for (const row of [...auditTips, ...auditsIn]) {
    const at = parseStoredUtc(row.at);
    if (!at) continue;
    if (row.action === "partida.completed") add(row.targetId, { at, kind: "conclude", pct: 100 });
    else {
      const restored = restoredPct(row.metadata);
      if (restored != null) add(row.targetId, { at, kind: "reopen", pct: restored });
    }
  }

  return {
    obraFirst,
    partidas: partidas.map((partida) => ({
      id: partida.id,
      name: partida.name,
      segmentId: partida.segmentId,
      progressPct: partida.progressPct,
      priorProgressPct: partida.priorProgressPct,
      completedAt: partida.completedAt,
      firstFrom: firstByPartida.get(partida.id) ?? null,
      events: coverConclusion(eventsByPartida.get(partida.id) ?? [], partida.completedAt),
    })),
  };
}

/** Null when the viewer cannot see the obra. An obra with no sealed progress change has `since: null` and no days. */
export async function getProjectPace(
  user: SessionUser,
  projectId: string,
  opts: ProgressClock = {},
): Promise<ProjectPace | null> {
  const { now, zone } = clock(opts);
  const project = await prisma.project.findFirst({
    where: { id: projectId, ...projectAccessWhere(user) },
    select: { id: true },
  });
  if (!project) return null;

  // The window start depends on the obra's first sealed change, which is at most
  // 12 weeks before `now`. One probe finds that instant; the rest of the reads
  // are five set queries, not one per partida.
  const probe = await prisma.$queryRaw<Array<{ at: string | null }>>(Prisma.sql`
    SELECT to_char(min(r."serverCreatedAt"), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at
    FROM "Registro" r
    JOIN "Partida" p ON p.id = r."partidaId"
    WHERE p."projectId" = ${projectId}
      AND p."deletedAt" IS NULL
      AND r."category" IS NULL
      AND r."progressPct" BETWEEN 0 AND 99
      AND r.text ~ ${PROGRESS_ENTRY_SQL}
  `);
  const obraFirst = parseStoredUtc(probe[0]?.at ?? null);
  if (!obraFirst) {
    return {
      since: null, obra: [], obraPace: null, segments: [],
      fastest: [], slowest: [], stalled: [], stalledMore: 0,
    };
  }
  const days = seriesDays(now, obraFirst, zone);
  const seriesStart = startOfDayUtc(days[0] ?? zonedDate(obraFirst, zone), zone);
  const loaded = await loadPartidaClocks(projectId, seriesStart, now);
  if (!loaded.obraFirst) {
    return {
      since: null, obra: [], obraPace: null, segments: [],
      fastest: [], slowest: [], stalled: [], stalledMore: 0,
    };
  }
  return projectSeries(loaded.partidas, loaded.obraFirst, now, zone);
}
