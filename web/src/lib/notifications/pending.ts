// R3 WS1: server-backed projection for the operational pending queue
// ("Pendientes por resolver" — /app/pending). This is NOT the offline sync
// queue (see components/pending-entries.tsx / "Pendientes de sincronización",
// Agent 4's per-partida local IndexedDB state) — never merge the two.
//
// Normalizes independent sources into one sortable/filterable list:
//   (a) OPEN ChangeRequests (kind CHANGE -> "request", kind ALERT -> "alert")
//   (b) unresolved registro reminders (reminderDueAt set, reminderResolvedAt null)
//   (c) open partidas past their due date ("partida")
//   (d) concluded partidas nobody has signed since ("signature")
//
// Every source is operationally bounded (open items only) and scoped by
// projectAccessWhere, so loading the full
// (filtered) set and sorting/paginating in memory is not the "fetch-all"
// anti-pattern the notifications search guards against — there is no
// unbounded historical table backing this projection.
import { NotificationSeverity, RequestKind } from "@prisma/client";
import { prisma } from "@/lib/db";
import { projectAccessWhere, type SessionUser } from "@/lib/authz/projects";
import { countUnsignedConcluded, listUnsignedConcluded, openReminderWhere, openRequestWhere, overduePartidaWhere } from "@/lib/work/action-rules";
import { dueDateIso } from "@/lib/partida/due-date";

export type PendingKind = "request" | "alert" | "reminder" | "partida" | "signature";

export type PendingItem = {
  id: string; // "req:<changeRequestId>" | "rem:<registroId>" | "due:<partidaId>" | "sig:<partidaId>"
  kind: PendingKind;
  projectId: string;
  projectName: string;
  partidaName: string | null;
  title: string;
  severity: NotificationSeverity;
  createdAt: Date;
  dueAt: Date | null;
  /** Calendar due date ("YYYY-MM-DD") of a partida; it has no time of day. */
  dueDate?: string;
  /** When the partida waiting for a signature was concluded. */
  concludedAt?: Date;
  overdue: boolean;
  authorName: string | null;
  deepLink: string;
};

export type PendingFilters = {
  kind?: PendingKind;
  projectId?: string;
  severity?: NotificationSeverity;
  onlyOverdue?: boolean;
};

// Reminders carry no explicit severity column (unlike ChangeRequest.severity).
// WS1 mapping (documented in the R3 remediation report): unresolved = IMPORTANT,
// overdue (dueAt < now) = CRITICAL.
function reminderSeverity(dueAt: Date, now: Date): NotificationSeverity {
  return dueAt.getTime() < now.getTime() ? NotificationSeverity.CRITICAL : NotificationSeverity.IMPORTANT;
}

// Sort contract (brief): CRITICAL first, then overdue (of the remaining),
// then IMPORTANT, then newest as the final tiebreak within each tier.
// Signatures come last: there can be one per concluded partida, and they must
// not push open requests off the first page.
function sortRank(item: PendingItem): number {
  if (item.kind === "signature") return 4;
  if (item.severity === NotificationSeverity.CRITICAL) return 0;
  if (item.overdue) return 1;
  if (item.severity === NotificationSeverity.IMPORTANT) return 2;
  return 3;
}

export async function loadPendingItems(user: SessionUser, filters: PendingFilters = {}): Promise<PendingItem[]> {
  const now = new Date();
  const activeAccessWhere = { AND: [projectAccessWhere(user), { archivedAt: null }] };
  const wants = (...kinds: PendingKind[]) => !filters.kind || kinds.includes(filters.kind);
  // Signature items are IMPORTANT and never overdue, so these filters would
  // discard every one: don't read them at all.
  const signaturesFilteredOut =
    filters.onlyOverdue || (filters.severity != null && filters.severity !== NotificationSeverity.IMPORTANT);

  const [requests, reminders, latePartidas, unsigned] = await Promise.all([
    !wants("request", "alert")
      ? Promise.resolve([])
      : prisma.changeRequest.findMany({
          where: {
            ...openRequestWhere(user),
            ...(filters.projectId ? { projectId: filters.projectId } : {}),
            ...(filters.kind === "request"
              ? { kind: RequestKind.CHANGE }
              : filters.kind === "alert"
                ? { kind: RequestKind.ALERT }
                : {}),
          },
          select: {
            id: true, code: true, title: true, kind: true, severity: true, createdAt: true,
            reminderDueAt: true, authorId: true, projectId: true,
            project: { select: { name: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 200,
        }),
    !wants("reminder")
      ? Promise.resolve([])
      : prisma.registro.findMany({
          where: {
            reminderDueAt: { not: null },
            reminderResolvedAt: null,
            partida: {
              deletedAt: null,
              project: activeAccessWhere,
              ...(filters.projectId ? { projectId: filters.projectId } : {}),
            },
          },
          select: {
            id: true, text: true, authorId: true, reminderDueAt: true, serverCreatedAt: true,
            partida: { select: { id: true, name: true, projectId: true, project: { select: { name: true } } } },
          },
          orderBy: { reminderDueAt: "asc" },
          take: 200,
        }),
    !wants("partida")
      ? Promise.resolve([])
      : prisma.partida.findMany({
          where: { ...overduePartidaWhere(user, now), ...(filters.projectId ? { projectId: filters.projectId } : {}) },
          select: { id: true, name: true, dueDate: true, createdAt: true, projectId: true, project: { select: { name: true } } },
          orderBy: { dueDate: "asc" },
          take: 200,
        }),
    !wants("signature") || signaturesFilteredOut
      ? Promise.resolve([])
      : listUnsignedConcluded(user, filters.projectId),
  ]);

  const authorIds = [...new Set([...requests.map((r) => r.authorId), ...reminders.map((r) => r.authorId)])];
  const authors = authorIds.length
    ? await prisma.user.findMany({ where: { id: { in: authorIds } }, select: { id: true, name: true } })
    : [];
  const authorMap = new Map(authors.map((a) => [a.id, a.name]));

  const items: PendingItem[] = [];

  for (const r of requests) {
    items.push({
      id: `req:${r.id}`,
      kind: r.kind === "ALERT" ? "alert" : "request",
      projectId: r.projectId,
      projectName: r.project.name,
      partidaName: null,
      title: `${r.code} · ${r.title}`,
      severity: r.severity === "CRITICAL" ? NotificationSeverity.CRITICAL : NotificationSeverity.IMPORTANT,
      createdAt: r.createdAt,
      dueAt: r.reminderDueAt,
      overdue: r.reminderDueAt != null && r.reminderDueAt.getTime() < now.getTime(),
      authorName: authorMap.get(r.authorId) ?? null,
      deepLink: `/app/projects/${r.projectId}/cambios/${r.id}`,
    });
  }

  for (const reg of reminders) {
    const due = reg.reminderDueAt!;
    items.push({
      id: `rem:${reg.id}`,
      kind: "reminder",
      projectId: reg.partida.projectId,
      projectName: reg.partida.project.name,
      partidaName: reg.partida.name,
      // Empty when the entry has no text; the screen says so in its language.
      title: reg.text?.trim() ? reg.text : "",
      severity: reminderSeverity(due, now),
      createdAt: reg.serverCreatedAt,
      dueAt: due,
      overdue: due.getTime() < now.getTime(),
      authorName: authorMap.get(reg.authorId) ?? null,
      deepLink: `/app/partidas/${reg.partida.id}`,
    });
  }

  for (const p of latePartidas) {
    items.push({
      id: `due:${p.id}`,
      kind: "partida",
      projectId: p.projectId,
      projectName: p.project.name,
      partidaName: null,
      title: p.name,
      severity: NotificationSeverity.IMPORTANT,
      createdAt: p.createdAt,
      dueAt: null,
      dueDate: dueDateIso(p.dueDate)!,
      overdue: true,
      authorName: null,
      deepLink: `/app/partidas/${p.id}`,
    });
  }

  for (const p of unsigned) {
    items.push({
      id: `sig:${p.id}`,
      kind: "signature",
      projectId: p.projectId,
      projectName: p.projectName,
      partidaName: null,
      title: p.name,
      severity: NotificationSeverity.IMPORTANT,
      createdAt: p.completedAt,
      dueAt: null,
      concludedAt: p.completedAt,
      overdue: false,
      authorName: null,
      deepLink: `/app/partidas/${p.id}#firma`,
    });
  }

  // Severity/overdue filters apply here (reminder severity is derived, not a
  // stored column, so it cannot be pushed into the reminder WHERE above).
  let filtered = items;
  if (filters.severity) filtered = filtered.filter((i) => i.severity === filters.severity);
  if (filters.onlyOverdue) filtered = filtered.filter((i) => i.overdue);

  filtered.sort((a, b) => {
    const ra = sortRank(a), rb = sortRank(b);
    if (ra !== rb) return ra - rb;
    return b.createdAt.getTime() - a.createdAt.getTime();
  });

  return filtered;
}

// Lightweight count for the sidebar badge (app/app/layout.tsx) — mirrors the
// same scope/openness rules as loadPendingItems without the row/author fetch.
export async function countPendingItems(user: SessionUser): Promise<number> {
  const counts = await Promise.all([
    prisma.changeRequest.count({ where: openRequestWhere(user) }),
    prisma.registro.count({ where: openReminderWhere(user) }),
    prisma.partida.count({ where: overduePartidaWhere(user) }),
    countUnsignedConcluded(user),
  ]);
  return counts.reduce((sum, n) => sum + n, 0);
}
