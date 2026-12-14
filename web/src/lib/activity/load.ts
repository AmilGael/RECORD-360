import { prisma } from "@/lib/db";
import { projectAccessWhere, type SessionUser } from "@/lib/authz/projects";
import { projectTabHref } from "@/lib/project/tabs";
import { buildActivityDashboard, windowStartDate } from "./aggregate";
import {
  DEFAULT_ACTIVITY_WINDOW,
  type ActivityDashboardData,
  type ActivityFilters,
  type ActivityWindowDays,
  type ActorInfo,
  type RawActivityMovement,
} from "./types";

const PER_SOURCE_LIMIT = 200;

export type LoadActivityOptions = {
  windowDays?: ActivityWindowDays;
  filters?: ActivityFilters;
  now?: Date;
};

function snippet(text: string | null | undefined, max = 140): string {
  const clean = (text ?? "").trim().replace(/\s+/g, " ");
  if (!clean) return "";
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

/**
 * Server-side loader for the cross-site Activity Dashboard (`/app`).
 *
 * Security:
 * - Resolves the caller's accessible active projects via `projectAccessWhere`.
 * - Short-circuits when zero projects are accessible.
 * - Every domain query filters strictly by `projectId: { in: projectIds }`.
 * - Actor lookup filters strictly by `companyId: user.companyId`.
 *
 * Performance:
 * - Bounded by `windowDays` (7 / 14 / 30 days) and `PER_SOURCE_LIMIT` per table.
 * - 3 flat round-trips total (projects -> parallel sources + seen -> actors),
 *   with zero N+1 queries.
 */
export async function loadActivityDashboard(
  user: SessionUser,
  options: LoadActivityOptions = {},
): Promise<ActivityDashboardData> {
  const now = options.now ?? new Date();
  const windowDays = options.windowDays ?? DEFAULT_ACTIVITY_WINDOW;
  const since = windowStartDate(now, windowDays);

  const projects = await prisma.project.findMany({
    where: { ...projectAccessWhere(user), archivedAt: null },
    select: { id: true, name: true, coverImageKey: true },
    orderBy: { name: "asc" },
  });

  if (projects.length === 0) {
    return buildActivityDashboard({
      projects: [],
      rawMovements: [],
      seenByProject: new Map(),
      actorsById: new Map(),
      viewerId: user.id,
      windowDays,
      since,
      now,
      filters: options.filters,
    });
  }

  const projectIds = projects.map((p) => p.id);

  const [
    seenRows,
    registros,
    openedRequests,
    resolvedRequests,
    documents,
    informes,
    signatures,
    partidas,
    segments,
  ] = await Promise.all([
    prisma.projectSeen.findMany({
      where: { userId: user.id, projectId: { in: projectIds } },
      select: { projectId: true, seenAt: true },
    }),
    // Exclude changeRequestId markers: resolving a change request writes one
    // automated marker per affected partida, and the resolution itself is
    // already surfaced by `resolvedRequests`.
    prisma.registro.findMany({
      where: {
        serverCreatedAt: { gte: since },
        changeRequestId: null,
        partida: { deletedAt: null, projectId: { in: projectIds } },
      },
      select: {
        id: true,
        text: true,
        category: true,
        authorId: true,
        serverCreatedAt: true,
        replyToId: true,
        correctionOfId: true,
        partida: { select: { id: true, name: true, projectId: true } },
        _count: { select: { attachments: true } },
      },
      orderBy: { serverCreatedAt: "desc" },
      take: PER_SOURCE_LIMIT,
    }),
    prisma.changeRequest.findMany({
      where: { projectId: { in: projectIds }, createdAt: { gte: since } },
      select: {
        id: true,
        projectId: true,
        code: true,
        kind: true,
        severity: true,
        title: true,
        authorId: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: PER_SOURCE_LIMIT,
    }),
    prisma.changeRequest.findMany({
      where: {
        projectId: { in: projectIds },
        status: { in: ["INTEGRATED", "REJECTED"] },
        resolvedAt: { gte: since },
      },
      select: {
        id: true,
        projectId: true,
        code: true,
        kind: true,
        severity: true,
        status: true,
        title: true,
        resolvedById: true,
        resolvedAt: true,
      },
      orderBy: { resolvedAt: "desc" },
      take: PER_SOURCE_LIMIT,
    }),
    prisma.document.findMany({
      where: { projectId: { in: projectIds }, createdAt: { gte: since } },
      select: {
        id: true,
        projectId: true,
        kind: true,
        title: true,
        fileName: true,
        uploadedById: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: PER_SOURCE_LIMIT,
    }),
    prisma.informe.findMany({
      where: {
        projectId: { in: projectIds },
        status: "READY",
        OR: [
          { generatedAt: { gte: since } },
          { generatedAt: null, createdAt: { gte: since } },
        ],
      },
      select: {
        id: true,
        projectId: true,
        requestedById: true,
        archetype: true,
        brief: true,
        generatedAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: PER_SOURCE_LIMIT,
    }),
    prisma.signature.findMany({
      where: {
        companyId: user.companyId,
        signedAt: { gte: since },
        partida: { deletedAt: null, projectId: { in: projectIds } },
      },
      select: {
        id: true,
        signerId: true,
        signerName: true,
        signerRole: true,
        statement: true,
        signedAt: true,
        partida: { select: { id: true, name: true, projectId: true } },
      },
      orderBy: { signedAt: "desc" },
      take: PER_SOURCE_LIMIT,
    }),
    prisma.partida.findMany({
      where: {
        projectId: { in: projectIds },
        deletedAt: null,
        OR: [{ createdAt: { gte: since } }, { completedAt: { gte: since } }],
      },
      select: {
        id: true,
        projectId: true,
        name: true,
        createdAt: true,
        completedAt: true,
        completedById: true,
      },
      orderBy: { createdAt: "desc" },
      take: PER_SOURCE_LIMIT,
    }),
    prisma.segment.findMany({
      where: {
        projectId: { in: projectIds },
        OR: [{ createdAt: { gte: since } }, { closedAt: { gte: since } }],
      },
      select: {
        id: true,
        projectId: true,
        name: true,
        createdAt: true,
        closedAt: true,
        closedById: true,
      },
      orderBy: { createdAt: "desc" },
      take: PER_SOURCE_LIMIT,
    }),
  ]);

  const rawMovements: RawActivityMovement[] = [];

  for (const r of registros) {
    const eventType = r.correctionOfId
      ? "registro.correction"
      : r.replyToId
        ? "registro.reply"
        : "registro.created";
    rawMovements.push({
      id: `reg:${r.id}`,
      kind: "registro",
      eventType,
      projectId: r.partida.projectId,
      actorId: r.authorId,
      occurredAt: r.serverCreatedAt,
      title: snippet(r.text),
      subtitle: r.partida.name,
      href: `/app/partidas/${r.partida.id}`,
      meta: {
        category: r.category,
        attachmentCount: r._count.attachments,
      },
    });
  }

  for (const cr of openedRequests) {
    rawMovements.push({
      id: `cr-open:${cr.id}`,
      kind: "solicitud",
      eventType: cr.kind === "ALERT" ? "alert.opened" : "request.opened",
      projectId: cr.projectId,
      actorId: cr.authorId,
      occurredAt: cr.createdAt,
      title: cr.title,
      subtitle: cr.code,
      href: `/app/projects/${cr.projectId}/cambios/${cr.id}`,
      meta: {
        requestCode: cr.code,
        requestKind: cr.kind,
        severity: cr.severity,
      },
    });
  }

  for (const cr of resolvedRequests) {
    if (!cr.resolvedAt) continue;
    rawMovements.push({
      id: `cr-res:${cr.id}`,
      kind: "solicitud",
      eventType: cr.status === "INTEGRATED" ? "request.integrated" : "request.rejected",
      projectId: cr.projectId,
      actorId: cr.resolvedById,
      occurredAt: cr.resolvedAt,
      title: cr.title,
      subtitle: cr.code,
      href: `/app/projects/${cr.projectId}/cambios/${cr.id}`,
      meta: {
        requestCode: cr.code,
        requestKind: cr.kind,
        severity: cr.severity,
      },
    });
  }

  for (const doc of documents) {
    rawMovements.push({
      id: `doc:${doc.id}`,
      kind: "documento",
      eventType: "document.uploaded",
      projectId: doc.projectId,
      actorId: doc.uploadedById,
      occurredAt: doc.createdAt,
      title: doc.title?.trim() || doc.fileName?.trim() || "",
      subtitle: doc.title?.trim() && doc.fileName?.trim() ? doc.fileName.trim() : null,
      href: projectTabHref(doc.projectId, "planos"),
      meta: { documentKind: doc.kind },
    });
  }

  for (const inf of informes) {
    const occurredAt = inf.generatedAt ?? inf.createdAt;
    if (occurredAt.getTime() < since.getTime()) continue;
    rawMovements.push({
      id: `inf:${inf.id}`,
      kind: "informe",
      eventType: "informe.generated",
      projectId: inf.projectId,
      actorId: inf.requestedById,
      occurredAt,
      title: snippet(inf.brief, 110),
      subtitle: null,
      href: projectTabHref(inf.projectId, "informes"),
      meta: { informeArchetype: inf.archetype },
    });
  }

  for (const sig of signatures) {
    rawMovements.push({
      id: `sig:${sig.id}`,
      kind: "firma",
      eventType: "signature.signed",
      projectId: sig.partida.projectId,
      actorId: sig.signerId,
      actorNameFallback: sig.signerName,
      actorRoleFallback: sig.signerRole,
      occurredAt: sig.signedAt,
      title: sig.partida.name,
      subtitle: snippet(sig.statement, 100) || null,
      href: `/app/partidas/${sig.partida.id}#firma`,
    });
  }

  for (const p of partidas) {
    if (p.createdAt.getTime() >= since.getTime()) {
      rawMovements.push({
        id: `par-new:${p.id}`,
        kind: "estructura",
        eventType: "partida.created",
        projectId: p.projectId,
        actorId: null,
        occurredAt: p.createdAt,
        title: p.name,
        subtitle: null,
        href: `/app/partidas/${p.id}`,
      });
    }
    if (p.completedAt && p.completedAt.getTime() >= since.getTime()) {
      rawMovements.push({
        id: `par-done:${p.id}`,
        kind: "estructura",
        eventType: "partida.completed",
        projectId: p.projectId,
        actorId: p.completedById,
        occurredAt: p.completedAt,
        title: p.name,
        subtitle: null,
        href: `/app/partidas/${p.id}`,
      });
    }
  }

  for (const seg of segments) {
    if (seg.createdAt.getTime() >= since.getTime()) {
      rawMovements.push({
        id: `seg-new:${seg.id}`,
        kind: "estructura",
        eventType: "segment.created",
        projectId: seg.projectId,
        actorId: null,
        occurredAt: seg.createdAt,
        title: seg.name,
        subtitle: null,
        href: projectTabHref(seg.projectId, "partidas", { block: seg.id }),
      });
    }
    if (seg.closedAt && seg.closedAt.getTime() >= since.getTime()) {
      rawMovements.push({
        id: `seg-closed:${seg.id}`,
        kind: "estructura",
        eventType: "segment.closed",
        projectId: seg.projectId,
        actorId: seg.closedById,
        occurredAt: seg.closedAt,
        title: seg.name,
        subtitle: null,
        href: projectTabHref(seg.projectId, "partidas", { block: seg.id }),
      });
    }
  }

  const actorIds = [
    ...new Set(rawMovements.map((m) => m.actorId).filter((id): id is string => Boolean(id))),
  ];
  const actorRows = actorIds.length
    ? await prisma.user.findMany({
        where: { id: { in: actorIds }, companyId: user.companyId },
        select: { id: true, name: true, role: true },
      })
    : [];

  const actorsById = new Map<string, ActorInfo>(actorRows.map((a) => [a.id, a]));
  const seenByProject = new Map<string, Date>(seenRows.map((s) => [s.projectId, s.seenAt]));

  return buildActivityDashboard({
    projects,
    rawMovements,
    seenByProject,
    actorsById,
    viewerId: user.id,
    windowDays,
    since,
    now,
    filters: options.filters,
  });
}
