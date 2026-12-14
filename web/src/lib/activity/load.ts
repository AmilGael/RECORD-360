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
        partida: {
          select: {
            id: true,
            name: true,
            projectId: true,
            segmentId: true,
            segment: { select: { id: true, name: true } },
          },
        },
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
        segments: {
          select: {
            segmentId: true,
            segment: { select: { id: true, name: true } },
          },
        },
        partidas: {
          where: { partida: { deletedAt: null } },
          select: {
            partidaId: true,
            partida: {
              select: {
                id: true,
                name: true,
                segmentId: true,
                segment: { select: { id: true, name: true } },
              },
            },
          },
        },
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
        segments: {
          select: {
            segmentId: true,
            segment: { select: { id: true, name: true } },
          },
        },
        partidas: {
          where: { partida: { deletedAt: null } },
          select: {
            partidaId: true,
            partida: {
              select: {
                id: true,
                name: true,
                segmentId: true,
                segment: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
      orderBy: { resolvedAt: "desc" },
      take: PER_SOURCE_LIMIT,
    }),
    prisma.document.findMany({
      where: { projectId: { in: projectIds }, createdAt: { gte: since } },
      select: {
        id: true,
        projectId: true,
        segmentId: true,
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
        segmentId: true,
        partidaId: true,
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
        partida: {
          select: {
            id: true,
            name: true,
            projectId: true,
            segmentId: true,
            segment: { select: { id: true, name: true } },
          },
        },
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
        segmentId: true,
        segment: { select: { id: true, name: true } },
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

  const knownSegmentNames = new Map<string, string>();
  const knownPartidas = new Map<
    string,
    { name: string; segmentId: string | null; segmentName: string | null }
  >();

  for (const seg of segments) {
    knownSegmentNames.set(seg.id, seg.name);
  }
  for (const r of registros) {
    const segId = r.partida.segment?.id ?? r.partida.segmentId ?? null;
    const segName = r.partida.segment?.name ?? null;
    if (segId && segName) knownSegmentNames.set(segId, segName);
    knownPartidas.set(r.partida.id, { name: r.partida.name, segmentId: segId, segmentName: segName });
  }
  for (const sig of signatures) {
    const segId = sig.partida.segment?.id ?? sig.partida.segmentId ?? null;
    const segName = sig.partida.segment?.name ?? null;
    if (segId && segName) knownSegmentNames.set(segId, segName);
    knownPartidas.set(sig.partida.id, {
      name: sig.partida.name,
      segmentId: segId,
      segmentName: segName,
    });
  }
  for (const p of partidas) {
    const segId = p.segment?.id ?? p.segmentId ?? null;
    const segName = p.segment?.name ?? null;
    if (segId && segName) knownSegmentNames.set(segId, segName);
    knownPartidas.set(p.id, { name: p.name, segmentId: segId, segmentName: segName });
  }
  for (const cr of [...openedRequests, ...resolvedRequests]) {
    for (const cs of cr.segments ?? []) {
      if (cs.segment?.name) knownSegmentNames.set(cs.segment.id, cs.segment.name);
    }
    for (const cp of cr.partidas ?? []) {
      if (cp.partida) {
        const segId = cp.partida.segment?.id ?? cp.partida.segmentId ?? null;
        const segName = cp.partida.segment?.name ?? null;
        if (segId && segName) knownSegmentNames.set(segId, segName);
        knownPartidas.set(cp.partida.id, {
          name: cp.partida.name,
          segmentId: segId,
          segmentName: segName,
        });
      }
    }
  }

  const missingSegmentIds = [
    ...new Set(
      [
        ...documents.map((d) => d.segmentId),
        ...informes.map((inf) => inf.segmentId),
      ].filter((id): id is string => Boolean(id) && !knownSegmentNames.has(id!)),
    ),
  ];
  const missingPartidaIds = [
    ...new Set(
      informes
        .map((inf) => inf.partidaId)
        .filter((id): id is string => Boolean(id) && !knownPartidas.has(id!)),
    ),
  ];

  const actorIdsPre = new Set<string>();
  for (const r of registros) if (r.authorId) actorIdsPre.add(r.authorId);
  for (const cr of openedRequests) if (cr.authorId) actorIdsPre.add(cr.authorId);
  for (const cr of resolvedRequests) if (cr.resolvedAt && cr.resolvedById) actorIdsPre.add(cr.resolvedById);
  for (const doc of documents) if (doc.uploadedById) actorIdsPre.add(doc.uploadedById);
  for (const inf of informes) {
    const occurredAt = inf.generatedAt ?? inf.createdAt;
    if (occurredAt.getTime() >= since.getTime() && inf.requestedById) {
      actorIdsPre.add(inf.requestedById);
    }
  }
  for (const sig of signatures) if (sig.signerId) actorIdsPre.add(sig.signerId);
  for (const p of partidas) {
    if (p.completedAt && p.completedAt.getTime() >= since.getTime() && p.completedById) {
      actorIdsPre.add(p.completedById);
    }
  }
  for (const seg of segments) {
    if (seg.closedAt && seg.closedAt.getTime() >= since.getTime() && seg.closedById) {
      actorIdsPre.add(seg.closedById);
    }
  }
  const actorIds = [...actorIdsPre];

  const [actorRows, extraSegments, extraPartidas] = await Promise.all([
    actorIds.length
      ? prisma.user.findMany({
          where: { id: { in: actorIds }, companyId: user.companyId },
          select: { id: true, name: true, role: true },
        })
      : Promise.resolve([]),
    missingSegmentIds.length
      ? prisma.segment.findMany({
          where: { id: { in: missingSegmentIds }, projectId: { in: projectIds } },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
    missingPartidaIds.length
      ? prisma.partida.findMany({
          where: { id: { in: missingPartidaIds }, projectId: { in: projectIds }, deletedAt: null },
          select: {
            id: true,
            name: true,
            segmentId: true,
            segment: { select: { id: true, name: true } },
          },
        })
      : Promise.resolve([]),
  ]);

  for (const seg of extraSegments) {
    knownSegmentNames.set(seg.id, seg.name);
  }
  for (const p of extraPartidas) {
    const segId = p.segment?.id ?? p.segmentId ?? null;
    const segName = p.segment?.name ?? null;
    if (segId && segName) knownSegmentNames.set(segId, segName);
    knownPartidas.set(p.id, { name: p.name, segmentId: segId, segmentName: segName });
  }

  type CrLinkInput = {
    segments?: { segmentId: string; segment?: { id: string; name: string } | null }[];
    partidas?: {
      partidaId: string;
      partida?: {
        id: string;
        name: string;
        segmentId?: string | null;
        segment?: { id: string; name: string } | null;
      } | null;
    }[];
  };

  function buildRequestLinks(cr: CrLinkInput) {
    const segMap = new Map<string, string>();
    const partidaEntries: {
      id: string;
      name: string;
      segmentId: string | null;
      segmentName: string | null;
    }[] = [];

    for (const cs of cr.segments ?? []) {
      const id = cs.segment?.id ?? cs.segmentId;
      const name = cs.segment?.name ?? knownSegmentNames.get(id) ?? id;
      segMap.set(id, name);
    }

    const seenPartidas = new Set<string>();
    for (const cp of cr.partidas ?? []) {
      const p = cp.partida;
      if (!p || seenPartidas.has(p.id)) continue;
      seenPartidas.add(p.id);
      const segId = p.segment?.id ?? p.segmentId ?? null;
      const segName = p.segment?.name ?? (segId ? knownSegmentNames.get(segId) ?? null : null);
      if (segId) segMap.set(segId, segName ?? segId);
      partidaEntries.push({
        id: p.id,
        name: p.name,
        segmentId: segId,
        segmentName: segName,
      });
    }

    const segmentIds = [...segMap.keys()];
    const partidaIds = partidaEntries.map((p) => p.id);
    if (segmentIds.length === 0 && partidaIds.length === 0) return undefined;

    return {
      segmentIds,
      partidaIds,
      segments: [...segMap.entries()].map(([id, name]) => ({ id, name })),
      partidas: partidaEntries,
    };
  }

  const rawMovements: RawActivityMovement[] = [];

  for (const r of registros) {
    const eventType = r.correctionOfId
      ? "registro.correction"
      : r.replyToId
        ? "registro.reply"
        : "registro.created";
    const segId = r.partida.segment?.id ?? r.partida.segmentId ?? null;
    const segName = r.partida.segment?.name ?? (segId ? knownSegmentNames.get(segId) ?? null : null);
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
      location: {
        segmentId: segId,
        segmentName: segName,
        partidaId: r.partida.id,
        partidaName: r.partida.name,
      },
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
      links: buildRequestLinks(cr),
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
      links: buildRequestLinks(cr),
      meta: {
        requestCode: cr.code,
        requestKind: cr.kind,
        severity: cr.severity,
      },
    });
  }

  for (const doc of documents) {
    const segId = doc.segmentId ?? null;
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
      location: {
        segmentId: segId,
        segmentName: segId ? knownSegmentNames.get(segId) ?? null : null,
        partidaId: null,
        partidaName: null,
      },
      meta: { documentKind: doc.kind },
    });
  }

  for (const inf of informes) {
    const occurredAt = inf.generatedAt ?? inf.createdAt;
    if (occurredAt.getTime() < since.getTime()) continue;
    const pInfo = inf.partidaId ? knownPartidas.get(inf.partidaId) : undefined;
    const segId = inf.segmentId ?? pInfo?.segmentId ?? null;
    const segName = segId ? knownSegmentNames.get(segId) ?? pInfo?.segmentName ?? null : null;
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
      location:
        segId || inf.partidaId
          ? {
              segmentId: segId,
              segmentName: segName,
              partidaId: inf.partidaId ?? null,
              partidaName: pInfo?.name ?? null,
            }
          : undefined,
      meta: { informeArchetype: inf.archetype },
    });
  }

  for (const sig of signatures) {
    const segId = sig.partida.segment?.id ?? sig.partida.segmentId ?? null;
    const segName = sig.partida.segment?.name ?? (segId ? knownSegmentNames.get(segId) ?? null : null);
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
      location: {
        segmentId: segId,
        segmentName: segName,
        partidaId: sig.partida.id,
        partidaName: sig.partida.name,
      },
    });
  }

  for (const p of partidas) {
    const segId = p.segment?.id ?? p.segmentId ?? null;
    const segName = p.segment?.name ?? (segId ? knownSegmentNames.get(segId) ?? null : null);
    const location = {
      segmentId: segId,
      segmentName: segName,
      partidaId: p.id,
      partidaName: p.name,
    };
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
        location,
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
        location,
      });
    }
  }

  for (const seg of segments) {
    const location = {
      segmentId: seg.id,
      segmentName: seg.name,
      partidaId: null,
      partidaName: null,
    };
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
        location,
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
        location,
      });
    }
  }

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
