import type { SessionUser } from "@/lib/authz/projects";
import { hasCompanyWideAccess, projectAccessWhere } from "@/lib/authz/projects";
import { prisma } from "@/lib/db";
import { dueDateIso } from "@/lib/partida/due-date";
import { getPartidaProgressHistory, type PartidaProgress } from "@/lib/progress/history";

const TEXT_LIMIT = 280;
const HASH_PREFIX_LEN = 8;
const RECENT_LIMIT = 5;

export type PartidaPreviewRegistro = {
  id: string;
  text: string | null;
  category: string | null;
  locationLabel: string | null;
  serverCreatedAt: string;
  authorName: string | null;
  attachmentCount: number;
  firstImageUrl: string | null;
  hashPrefix: string;
  progressPct: number | null;
};

export type PartidaPreview = {
  id: string;
  name: string;
  projectId: string;
  segment: { id: string; name: string; closedAt: string | null } | null;
  progressPct: number;
  completedAt: string | null;
  /** "YYYY-MM-DD" or null. */
  dueDate: string | null;
  registroCount: number;
  openRequestCount: number;
  canEdit: boolean;
  tags: string[];
  registros: PartidaPreviewRegistro[];
  /** Newest first. The role is the stored enum; the view localizes it. */
  signatures: { id: string; signerName: string; signerRole: string; signedAt: string }[];
  progress: PartidaProgress | null;
  budget?: {
    code: string;
    description: string;
    unit: string;
    quantity: string | null;
    source: string;
    fileUrl: string;
    fileName: string;
  } | null;
};

/** Latest registro time per partida, one groupBy. Missing ids are absent from the map. */
export async function lastActivityByPartidaIds(partidaIds: string[]): Promise<Map<string, string>> {
  if (partidaIds.length === 0) return new Map();
  const rows = await prisma.registro.groupBy({
    by: ["partidaId"],
    where: { partidaId: { in: partidaIds } },
    _max: { serverCreatedAt: true },
  });
  const out = new Map<string, string>();
  for (const row of rows) {
    if (row._max.serverCreatedAt) out.set(row.partidaId, row._max.serverCreatedAt.toISOString());
  }
  return out;
}

export async function getPartidaPreview(user: SessionUser, partidaId: string): Promise<PartidaPreview | null> {
  const partida = await prisma.partida.findFirst({
    where: { id: partidaId, deletedAt: null, project: projectAccessWhere(user) },
    select: {
      id: true,
      name: true,
      projectId: true,
      segmentId: true,
      progressPct: true,
      completedAt: true,
      dueDate: true,
      segment: { select: { id: true, name: true, closedAt: true } },
      tags: { select: { tag: { select: { name: true } } } },
      budgetCode: true,
      budgetDescription: true,
      budgetUnit: true,
      budgetQuantity: true,
      budgetSource: true,
      budgetImport: { select: { document: { select: { url: true, fileName: true } } } },
      _count: { select: { registros: true } },
    },
  });
  if (!partida) return null;

  const canEdit = hasCompanyWideAccess(user.role)
    || Boolean(await prisma.projectAssignment.findFirst({
      where: { projectId: partida.projectId, userId: user.id },
      select: { id: true },
    }));

  const openWhere = {
    projectId: partida.projectId,
    status: "OPEN" as const,
    OR: [
      { partidas: { some: { partidaId: partida.id } } },
      ...(partida.segmentId ? [{ segments: { some: { segmentId: partida.segmentId } } }] : []),
    ],
  };

  const [registros, openRequestCount, signatures, progress] = await Promise.all([
    prisma.registro.findMany({
      where: { partidaId: partida.id },
      orderBy: [{ serverCreatedAt: "desc" }, { id: "desc" }],
      take: RECENT_LIMIT,
      select: {
        id: true,
        text: true,
        category: true,
        serverCreatedAt: true,
        authorId: true,
        hash: true,
        progressPct: true,
        location: { select: { label: true } },
        attachments: { select: { fileType: true, url: true } },
      },
    }),
    prisma.changeRequest.count({ where: openWhere }),
    prisma.signature.findMany({
      where: { partidaId: partida.id, companyId: user.companyId },
      orderBy: [{ signedAt: "desc" }, { id: "desc" }],
      select: { id: true, signerName: true, signerRole: true, signedAt: true },
    }),
    getPartidaProgressHistory(user, partida.id),
  ]);

  const authorIds = [...new Set(registros.map((r) => r.authorId))];
  const authors = authorIds.length
    ? await prisma.user.findMany({
      where: { id: { in: authorIds }, companyId: user.companyId },
      select: { id: true, name: true },
    })
    : [];
  const authorMap = new Map(authors.map((a) => [a.id, a.name]));

  return {
    id: partida.id,
    name: partida.name,
    projectId: partida.projectId,
    segment: partida.segment
      ? {
        id: partida.segment.id,
        name: partida.segment.name,
        closedAt: partida.segment.closedAt?.toISOString() ?? null,
      }
      : null,
    progressPct: partida.progressPct,
    completedAt: partida.completedAt?.toISOString() ?? null,
    dueDate: dueDateIso(partida.dueDate),
    registroCount: partida._count.registros,
    openRequestCount,
    canEdit,
    tags: partida.tags.map((x) => x.tag.name),
    registros: registros.map((r) => ({
      id: r.id,
      text: r.text ? r.text.slice(0, TEXT_LIMIT) : null,
      category: r.category,
      locationLabel: r.location?.label ?? null,
      serverCreatedAt: r.serverCreatedAt.toISOString(),
      authorName: authorMap.get(r.authorId) ?? null,
      attachmentCount: r.attachments.length,
      firstImageUrl: r.attachments.find((a) => a.fileType === "IMAGE")?.url ?? null,
      hashPrefix: r.hash.slice(0, HASH_PREFIX_LEN),
      progressPct: r.progressPct,
    })),
    signatures: signatures.map((s) => ({
      id: s.id,
      signerName: s.signerName,
      signerRole: s.signerRole,
      signedAt: s.signedAt.toISOString(),
    })),
    progress,
    budget: partida.budgetDescription && partida.budgetImport
      ? {
        code: partida.budgetCode ?? "",
        description: partida.budgetDescription,
        unit: partida.budgetUnit ?? "",
        quantity: partida.budgetQuantity?.toString() ?? null,
        source: partida.budgetSource ?? "",
        fileUrl: partida.budgetImport.document.url,
        fileName: partida.budgetImport.document.fileName ?? "",
      }
      : null,
  };
}
