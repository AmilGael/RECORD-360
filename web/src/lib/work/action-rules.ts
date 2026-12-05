// What "needs my action" means. The notification lanes and their badge,
// Pendientes and the obras list all read it from here.
import { Prisma, type NotificationSeverity } from "@prisma/client";
import { projectAccessWhere, type SessionUser } from "@/lib/authz/projects";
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

/** Solicitudes and alerts nobody has closed, on the obras this user can open. */
export function openRequestWhere(user: SessionUser): Prisma.ChangeRequestWhereInput {
  return { status: "OPEN", project: projectAccessWhere(user) };
}

/** Registro reminders nobody has resolved, on the obras this user can open. */
export function openReminderWhere(user: SessionUser): Prisma.RegistroWhereInput {
  return { reminderDueAt: { not: null }, reminderResolvedAt: null, partida: { deletedAt: null, project: projectAccessWhere(user) } };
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
    project: { AND: [projectAccessWhere(user), { archivedAt: null }] },
  };
}

/**
 * Concluded partidas with no signature made at or after their conclusion, so
 * reopening and concluding again asks for a new one. Anyone who can open the
 * obra sees them: the owner has not said which role must sign. Archived
 * partidas and archived obras are left out. Raw SQL because the comparison is
 * between columns of two tables.
 */
export async function unsignedConcludedPartidaIds(user: SessionUser, projectId?: string): Promise<string[]> {
  const projects = await prisma.project.findMany({
    where: { AND: [projectAccessWhere(user), { archivedAt: null }, ...(projectId ? [{ id: projectId }] : [])] },
    select: { id: true },
  });
  if (projects.length === 0) return [];
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT p."id" FROM "Partida" p
    WHERE p."projectId" IN (${Prisma.join(projects.map((x) => x.id))})
      AND p."deletedAt" IS NULL AND p."completedAt" IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM "Signature" s WHERE s."partidaId" = p."id" AND s."signedAt" >= p."completedAt"
      )`;
  return rows.map((r) => r.id);
}
