// What "needs my action" means. The notification lanes and their badge,
// Pendientes and the obras list all read it from here.
import { Prisma, type NotificationSeverity } from "@prisma/client";
import { hasCompanyWideAccess, projectAccessWhere, type SessionUser } from "@/lib/authz/projects";
import { todayAsStoredDate } from "@/lib/partida/due-date";
import { prisma } from "@/lib/db";
import { LEGACY_TYPE_ALIASES, type EventKey } from "@/lib/notifications/events";

export type Lane = "action" | "activity";

// Change requests, alerts and failed reports wait on somebody. Anything of
// CRITICAL severity does too, whatever its event. The rest is activity.
// (The app has no mentions and no per-item assignee, so neither appears here.)
export const ACTION_EVENT_KEYS: readonly EventKey[] = ["request.created", "alert.created", "informe.failed"];

const ACTION_KEYS: string[] = [
  ...ACTION_EVENT_KEYS,
  ...Object.entries(LEGACY_TYPE_ALIASES).filter(([, key]) => ACTION_EVENT_KEYS.includes(key)).map(([legacy]) => legacy),
];

export function laneOfEvent(eventKey: string, severity?: NotificationSeverity | null): Lane {
  return severity === "CRITICAL" || ACTION_KEYS.includes(eventKey) ? "action" : "activity";
}

/**
 * Lane for the notifications page. A type or a critical severity names the
 * lane, so a filter never opens the lane that cannot contain its rows.
 */
export function laneForNotificationQuery(
  type: string | undefined,
  severity: NotificationSeverity | undefined,
  requestedLane: string | undefined,
): Lane {
  if (type || severity === "CRITICAL") return laneOfEvent(type ?? "", severity);
  return requestedLane === "activity" ? "activity" : "action";
}

/** The same rule over "Notification" columns. Never NULL, so NOT() is safe. */
export function laneSql(lane: Lane): Prisma.Sql {
  const keys = Prisma.join(ACTION_KEYS);
  const action = Prisma.sql`COALESCE("eventKey" IN (${keys}) OR "type" IN (${keys}) OR "severity" = 'CRITICAL', false)`;
  return lane === "action" ? action : Prisma.sql`NOT ${action}`;
}

/**
 * A critical notification still waiting: one that points at a solicitud stops
 * being pinned once that solicitud is integrated or rejected. Correlates on
 * "Notification".link, so use it only inside a query over "Notification".
 */
export function unresolvedCriticalSql(): Prisma.Sql {
  return Prisma.sql`COALESCE("severity" = 'CRITICAL' AND NOT EXISTS (
    SELECT 1 FROM "ChangeRequest" cr
    WHERE "Notification"."link" = '/app/projects/' || cr."projectId" || '/cambios/' || cr."id"
      AND cr."status" <> 'OPEN'
  ), false)`;
}

function activeProjectAccessWhere(user: SessionUser): Prisma.ProjectWhereInput {
  return { AND: [projectAccessWhere(user), { archivedAt: null }] };
}

/** Solicitudes and alerts nobody has closed, on active obras this user can open. */
export function openRequestWhere(user: SessionUser): Prisma.ChangeRequestWhereInput {
  return { status: "OPEN", project: activeProjectAccessWhere(user) };
}

/** Registro reminders nobody has resolved, on active obras this user can open. */
export function openReminderWhere(user: SessionUser): Prisma.RegistroWhereInput {
  return {
    reminderDueAt: { not: null },
    reminderResolvedAt: null,
    partida: { deletedAt: null, project: activeProjectAccessWhere(user) },
  };
}

/**
 * Open partidas whose due date is before today (app clock). Archived partidas
 * (deletedAt) and partidas of archived obras are not waiting on anyone.
 */
export function overduePartidaWhere(user: SessionUser, now: Date = new Date()): Prisma.PartidaWhereInput {
  return {
    deletedAt: null,
    completedAt: null,
    dueDate: { lt: todayAsStoredDate(now) },
    project: activeProjectAccessWhere(user),
  };
}

const MAX_UNSIGNED_CONCLUDED_LIST = 200;

/**
 * FROM and WHERE of the concluded partidas with no signature made at or after
 * their conclusion, so reopening and concluding again asks for a new one.
 * Anyone who can open the active obra sees them. Archived partidas and archived
 * obras are excluded. Tenant + assignment scoping is inlined into the SQL so
 * no separate project lookup query is needed.
 */
function unsignedConcludedSql(user: SessionUser, projectId?: string): Prisma.Sql {
  const assignmentFilter = hasCompanyWideAccess(user.role)
    ? Prisma.empty
    : Prisma.sql`AND EXISTS (
        SELECT 1 FROM "ProjectAssignment" pa
        WHERE pa."projectId" = pr."id" AND pa."userId" = ${user.id}
      )`;
  const projectFilter = projectId ? Prisma.sql`AND pr."id" = ${projectId}` : Prisma.empty;
  return Prisma.sql`
    FROM "Partida" p
    JOIN "Project" pr ON pr."id" = p."projectId"
    WHERE pr."companyId" = ${user.companyId}
      AND pr."archivedAt" IS NULL
      ${assignmentFilter}
      ${projectFilter}
      AND p."deletedAt" IS NULL
      AND p."completedAt" IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM "Signature" s WHERE s."partidaId" = p."id" AND s."signedAt" >= p."completedAt"
      )`;
}

/** How many wait for a signature, counted by the database (every /app page asks). */
export async function countUnsignedConcluded(user: SessionUser): Promise<number> {
  const from = unsignedConcludedSql(user);
  const [{ count }] = await prisma.$queryRaw<{ count: number }[]>`SELECT COUNT(*)::int AS "count" ${from}`;
  return count;
}

export type UnsignedConcluded = { id: string; name: string; completedAt: Date; projectId: string; projectName: string };

/** The same partidas, capped to the most recent 200 so unpaginated callers stay bounded. */
export async function listUnsignedConcluded(user: SessionUser, projectId?: string): Promise<UnsignedConcluded[]> {
  const from = unsignedConcludedSql(user, projectId);
  return prisma.$queryRaw<UnsignedConcluded[]>`
    SELECT p."id", p."name", p."completedAt", p."projectId", pr."name" AS "projectName" ${from}
    ORDER BY p."completedAt" DESC
    LIMIT ${MAX_UNSIGNED_CONCLUDED_LIST}`;
}
