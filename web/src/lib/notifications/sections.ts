import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { pageWindow } from "@/lib/feed/paginate";
import { notificationWhereSql, type NotificationFilters } from "@/lib/notifications/query";
import { projectHrefWithParams } from "@/lib/project/space-links";
import { UNGROUPED_FILTER } from "@/lib/project/partida-filter";
import { APP_TIME_ZONE } from "@/lib/time/zone";
import type { Lang } from "@/i18n/dictionaries";
import { localizeNotification } from "@/lib/notifications/messages";
import { unresolvedCriticalSql } from "@/lib/work/action-rules";
import type { NotificationListItem, NotificationSection, NotificationSectionsState } from "@/lib/notifications/sections-state";

export type { NotificationListItem, NotificationSection, NotificationSectionsState };

/** Newest unresolved critical rows pinned above the lists. Anything past this stays in those lists. */
const PINNED_LIMIT = 50;

const ITEM_SELECT = {
  id: true,
  title: true,
  body: true,
  messageKey: true,
  messageParams: true,
  link: true,
  severity: true,
  createdAt: true,
  readAt: true,
} satisfies Prisma.NotificationSelect;

type Group = { ids: string[]; partidas: number; projectId: string | null; segmentId: string | null };

// One row per notification, except completions: those group by obra, block and
// calendar day in the app's zone.
function groupedSql(where: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`
    FROM (SELECT "id", "link", "eventKey", "severity", "createdAt" FROM "Notification" WHERE ${where}) n
    LEFT JOIN "Partida" p ON n."eventKey" = 'partida.completed' AND n."link" = '/app/partidas/' || p."id"
    GROUP BY CASE WHEN p."id" IS NULL THEN n."id"
      ELSE concat(p."projectId", ':', COALESCE(p."segmentId", ''), ':', ((n."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${APP_TIME_ZONE}::text)::date)
    END`;
}

const NEWEST = Prisma.sql`max(n."createdAt") DESC`;
// Postgres enum declaration order is SUCCESS, IMPORTANT, CRITICAL, so DESC with
// nulls last yields CRITICAL, IMPORTANT, SUCCESS, then none.
const BY_SEVERITY = Prisma.sql`max(n."severity") DESC NULLS LAST, max(n."createdAt") DESC`;

async function countGroups(where: Prisma.Sql): Promise<number> {
  const rows = await prisma.$queryRaw<{ n: number }[]>(
    Prisma.sql`SELECT count(*)::int AS n FROM (SELECT 1 ${groupedSql(where)}) g`,
  );
  return rows[0]?.n ?? 0;
}

function pageGroups(where: Prisma.Sql, order: Prisma.Sql, take: number, skip: number): Promise<Group[]> {
  return prisma.$queryRaw<Group[]>(Prisma.sql`
    SELECT array_agg(n."id" ORDER BY n."createdAt" DESC) AS ids,
      count(DISTINCT p."id")::int AS partidas,
      max(p."projectId") AS "projectId",
      max(p."segmentId") AS "segmentId"
    ${groupedSql(where)}
    ORDER BY ${order}
    LIMIT ${take} OFFSET ${skip}`);
}

/** Loads the rows behind a page of groups, keeping the groups' order. */
async function toItems(userId: string, groups: Group[], lang: Lang): Promise<NotificationListItem[]> {
  if (groups.length === 0) return [];
  const rolled = groups.filter((g) => g.partidas > 1);
  const [rows, segments, projects] = await Promise.all([
    prisma.notification.findMany({ where: { userId, id: { in: groups.map((g) => g.ids[0]) } }, select: ITEM_SELECT }),
    rolled.length
      ? prisma.segment.findMany({ where: { id: { in: rolled.flatMap((g) => g.segmentId ?? []) } }, select: { id: true, name: true } })
      : [],
    rolled.length
      ? prisma.project.findMany({ where: { id: { in: rolled.flatMap((g) => g.projectId ?? []) } }, select: { id: true, name: true } })
      : [],
  ]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const segmentName = new Map(segments.map((s) => [s.id, s.name]));
  const projectName = new Map(projects.map((p) => [p.id, p.name]));

  return groups.flatMap((g) => {
    const row = byId.get(g.ids[0]);
    if (!row) return [];
    const { id, link, severity, createdAt, readAt } = row;
    const item = { id, link, severity, createdAt, readAt };
    const text = localizeNotification(row, lang);
    if (g.partidas <= 1) return [{ ...item, ...text, ids: g.ids }];
    return [{
      ...item,
      ...text,
      ids: g.ids,
      body: null,
      link: projectHrefWithParams(g.projectId!, { block: g.segmentId ?? UNGROUPED_FILTER }),
      rollup: {
        block: g.segmentId ? segmentName.get(g.segmentId) ?? null : null,
        project: projectName.get(g.projectId!) ?? "",
        partidas: g.partidas,
      },
    }];
  });
}

async function loadSection(
  userId: string,
  where: Prisma.Sql | null,
  order: Prisma.Sql,
  page: number,
  pageSize: number,
  lang: Lang,
): Promise<NotificationSection> {
  const total = where ? await countGroups(where) : 0;
  const win = pageWindow(total, page, pageSize);
  const items = where && total > 0 ? await toItems(userId, await pageGroups(where, order, pageSize, win.skip), lang) : [];
  return { items, total, ...win };
}

/**
 * The inbox: unread and read sections, paged independently, plus (in the action
 * lane) the unresolved critical rows pinned above them. With status `done` the
 * read section lists what was marked Hecho.
 */
export async function getNotificationSections(
  userId: string,
  filters: NotificationFilters,
  opts: { unreadPage: number; readPage: number; pageSize: number },
  lang: Lang = "es",
): Promise<NotificationSectionsState & { pinned: NotificationListItem[] }> {
  const { status, ...rest } = filters;
  const { unreadPage, readPage, pageSize } = opts;
  const done = status === "done";
  const pins = rest.lane === "action" && !done;

  const showUnread = !done && status !== "read";
  const showRead = status !== "unread";

  const pinnedWhere = Prisma.sql`${notificationWhereSql(userId, { ...rest, status }, lang)} AND "doneAt" IS NULL AND ${unresolvedCriticalSql()}`;
  // Only the rows actually pinned leave the lists. Excluding every unresolved
  // critical row would hide anything past PINNED_LIMIT while the badge still counts it.
  const pinnedGroups = pins ? await pageGroups(pinnedWhere, NEWEST, PINNED_LIMIT, 0) : [];
  const pinnedIds = pinnedGroups.flatMap((g) => g.ids);
  const where = (s: "unread" | "read" | "done") => {
    const base = notificationWhereSql(userId, { ...rest, status: s }, lang);
    return pinnedIds.length > 0 ? Prisma.sql`${base} AND "id" NOT IN (${Prisma.join(pinnedIds)})` : base;
  };
  const [unread, read, pinned] = await Promise.all([
    loadSection(userId, showUnread ? where("unread") : null, BY_SEVERITY, unreadPage, pageSize, lang),
    loadSection(userId, showRead ? where(done ? "done" : "read") : null, NEWEST, readPage, pageSize, lang),
    pins ? toItems(userId, pinnedGroups, lang) : Promise.resolve([]),
  ]);
  return { unread, read, pinned };
}

/** Unread rows in "Requiere acción": the sidebar badge. */
export async function countActionUnread(userId: string): Promise<number> {
  const rows = await prisma.$queryRaw<{ n: number }[]>(Prisma.sql`
    SELECT count(*)::int AS n FROM "Notification"
    WHERE ${notificationWhereSql(userId, { lane: "action", status: "unread" })}`);
  return rows[0]?.n ?? 0;
}

/** Unread groups per lane, for the two lane tabs. Same rollup as the lists. */
export async function countUnreadByLane(userId: string): Promise<{ action: number; activity: number }> {
  const [action, activity] = await Promise.all([
    countGroups(notificationWhereSql(userId, { lane: "action", status: "unread" })),
    countGroups(notificationWhereSql(userId, { lane: "activity", status: "unread" })),
  ]);
  return { action, activity };
}
