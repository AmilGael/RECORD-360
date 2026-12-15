import { prisma } from "@/lib/db";
import type { SessionUser } from "@/lib/authz/projects";
import { pageWindow } from "@/lib/feed/paginate";
import { PAGE_SIZE } from "./limits";
import type { SealInput } from "./seal";

export async function listSupervisions(user: SessionUser, projectId: string, page: number) {
  const total = await prisma.supervision.count({ where: { projectId } });
  const window = pageWindow(total, page, PAGE_SIZE);
  const rows = await prisma.supervision.findMany({
    where: { projectId },
    orderBy: [{ serverCreatedAt: "desc" }, { id: "desc" }],
    skip: window.skip,
    take: PAGE_SIZE,
    select: {
      id: true,
      authorName: true,
      startedAt: true,
      serverCreatedAt: true,
      reads: { where: { userId: user.id }, select: { readAt: true } },
      observations: {
        select: {
          priority: true,
          _count: { select: { photos: true } },
        },
      },
    },
  });
  return {
    ...window,
    total,
    rows: rows.map((row) => {
      const counts = { LOW: 0, MEDIUM: 0, CRITICAL: 0 };
      let photos = 0;
      for (const observation of row.observations) {
        counts[observation.priority] += 1;
        photos += observation._count.photos;
      }
      return {
        id: row.id,
        authorName: row.authorName,
        startedAt: row.startedAt,
        serverCreatedAt: row.serverCreatedAt,
        read: row.reads.length > 0,
        counts,
        photos,
      };
    }),
  };
}

export async function loadSealInput(supervisionId: string): Promise<{ input: SealInput; seal: string } | null> {
  const row = await prisma.supervision.findUnique({
    where: { id: supervisionId },
    include: {
      observations: { orderBy: { position: "asc" }, include: { photos: { orderBy: { position: "asc" } } } },
    },
  });
  if (!row) return null;
  return {
    seal: row.seal,
    input: {
      projectId: row.projectId,
      authorId: row.authorId,
      authorName: row.authorName,
      authorRole: row.authorRole,
      startedAt: row.startedAt.toISOString(),
      clientCapturedAt: row.clientCapturedAt.toISOString(),
      serverCreatedAt: row.serverCreatedAt.toISOString(),
      signatureSha256: row.signatureSha256,
      observations: row.observations.map((observation) => ({
        segmentId: observation.segmentId,
        segmentName: observation.segmentName,
        priority: observation.priority,
        description: observation.description,
        photos: observation.photos.map((photo) => ({ sha256: photo.sha256, pdfSha256: photo.pdfSha256 })),
      })),
    },
  };
}

export async function loadSupervisionDetail(supervisionId: string) {
  return prisma.supervision.findUnique({
    where: { id: supervisionId },
    include: {
      project: { select: { id: true, name: true, companyId: true } },
      observations: {
        orderBy: { position: "asc" },
        include: { photos: { orderBy: { position: "asc" } } },
      },
      replies: { orderBy: { position: "asc" } },
      reads: {
        orderBy: { readAt: "asc" },
        include: { user: { select: { name: true } } },
      },
    },
  });
}
