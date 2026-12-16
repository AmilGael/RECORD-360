import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Role } from "@prisma/client";

const prismaMock = vi.hoisted(() => ({
  project: { findMany: vi.fn(), findFirst: vi.fn() },
  projectSeen: { findMany: vi.fn(), upsert: vi.fn() },
  registro: { findMany: vi.fn() },
  changeRequest: { findMany: vi.fn() },
  document: { findMany: vi.fn() },
  informe: { findMany: vi.fn() },
  signature: { findMany: vi.fn() },
  partida: { findMany: vi.fn() },
  segment: { findMany: vi.fn() },
  user: { findMany: vi.fn() },
  $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
}));

const requireFreshSessionMock = vi.hoisted(() => vi.fn());
const revalidatePathMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db", () => ({ prisma: prismaMock }));
vi.mock("@/lib/auth/session", () => ({ requireFreshSession: requireFreshSessionMock }));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));

import { recordSiteVisit } from "@/app/actions/activity";
import { POST as markProjectSeenPost } from "@/app/api/projects/[id]/seen/route";
import { loadActivityDashboard } from "@/lib/activity/load";
import { markAllAccessibleProjectsSeen, touchProjectSeen } from "@/lib/activity/seen";

const NOW = new Date("2026-12-14T16:00:00.000Z");

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.project.findMany.mockResolvedValue([]);
  prismaMock.project.findFirst.mockResolvedValue(null);
  prismaMock.projectSeen.findMany.mockResolvedValue([]);
  prismaMock.projectSeen.upsert.mockResolvedValue({});
  prismaMock.registro.findMany.mockResolvedValue([]);
  prismaMock.changeRequest.findMany.mockResolvedValue([]);
  prismaMock.document.findMany.mockResolvedValue([]);
  prismaMock.informe.findMany.mockResolvedValue([]);
  prismaMock.signature.findMany.mockResolvedValue([]);
  prismaMock.partida.findMany.mockResolvedValue([]);
  prismaMock.segment.findMany.mockResolvedValue([]);
  prismaMock.user.findMany.mockResolvedValue([]);
});

describe("loadActivityDashboard access scoping and query bounds", () => {
  it("scopes RESIDENT users strictly to assigned active sites in their company", async () => {
    const resident = { id: "u-res", companyId: "co-1", role: Role.RESIDENT };
    await loadActivityDashboard(resident, { now: NOW });

    expect(prismaMock.project.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          companyId: "co-1",
          archivedAt: null,
          assignments: { some: { userId: "u-res" } },
        },
      }),
    );
    // Zero accessible projects => short-circuits without running any movement queries.
    expect(prismaMock.registro.findMany).not.toHaveBeenCalled();
    expect(prismaMock.changeRequest.findMany).not.toHaveBeenCalled();
    expect(prismaMock.document.findMany).not.toHaveBeenCalled();
    expect(prismaMock.informe.findMany).not.toHaveBeenCalled();
    expect(prismaMock.signature.findMany).not.toHaveBeenCalled();
    expect(prismaMock.partida.findMany).not.toHaveBeenCalled();
    expect(prismaMock.segment.findMany).not.toHaveBeenCalled();
    expect(prismaMock.projectSeen.findMany).not.toHaveBeenCalled();
  });

  it("scopes SUPERVISOR users to assigned active sites too", async () => {
    const supervisor = { id: "u-sup", companyId: "co-1", role: Role.SUPERVISOR };
    await loadActivityDashboard(supervisor, { now: NOW });

    expect(prismaMock.project.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          companyId: "co-1",
          archivedAt: null,
          assignments: { some: { userId: "u-sup" } },
        },
      }),
    );
  });

  it("scopes ADMIN and MANAGER to all active company sites and bounds every domain query", async () => {
    const admin = { id: "u-admin", companyId: "co-1", role: Role.ADMIN };
    prismaMock.project.findMany.mockResolvedValue([
      { id: "p-1", name: "Obra Uno", coverImageKey: null },
      { id: "p-2", name: "Obra Dos", coverImageKey: null },
    ]);
    prismaMock.registro.findMany.mockResolvedValue([
      {
        id: "r-1",
        text: "Hormigón listo",
        category: "PROCESOS",
        authorId: "u-res",
        serverCreatedAt: new Date("2026-12-14T14:00:00.000Z"),
        replyToId: null,
        correctionOfId: null,
        partida: { id: "par-1", name: "Losa N2", projectId: "p-1" },
        _count: { attachments: 2 },
      },
    ]);
    prismaMock.user.findMany.mockResolvedValue([
      { id: "u-res", name: "Ing. Carlos", role: Role.RESIDENT },
    ]);

    const res = await loadActivityDashboard(admin, { windowDays: 7, now: NOW });

    expect(prismaMock.project.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId: "co-1", archivedAt: null },
      }),
    );

    const expectedSince = new Date(NOW.getTime() - 7 * 86_400_000);

    // Registros exclude change-request integration markers and deleted partidas, and are bounded (PER_SOURCE_LIMIT + 1 to detect truncation).
    expect(prismaMock.registro.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          serverCreatedAt: { gte: expectedSince },
          changeRequestId: null,
          partida: { deletedAt: null, projectId: { in: ["p-1", "p-2"] } },
        },
        take: 201,
      }),
    );

    // Documents, informes, signatures, partidas, segments all scoped to accessible projectIds.
    expect(prismaMock.document.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { projectId: { in: ["p-1", "p-2"] }, createdAt: { gte: expectedSince } },
        take: 201,
      }),
    );
    expect(prismaMock.signature.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          companyId: "co-1",
          signedAt: { gte: expectedSince },
          partida: { deletedAt: null, projectId: { in: ["p-1", "p-2"] } },
        },
        take: 201,
      }),
    );

    // Actor lookup is strictly tenant-scoped by companyId.
    expect(prismaMock.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ["u-res"] }, companyId: "co-1" },
      }),
    );

    expect(res.summary.total).toBe(1);
    expect(res.summary.unread).toBe(1);
    expect(res.timeline[0].actorName).toBe("Ing. Carlos");
    expect(res.timeline[0].meta?.attachmentCount).toBe(2);
  });

  it("drops deleted/purged partida and segment refs on Informe and Document instead of emitting raw CUIDs", async () => {
    const admin = { id: "u-admin", companyId: "co-1", role: Role.ADMIN };
    prismaMock.project.findMany.mockResolvedValue([
      { id: "p-1", name: "Obra Uno", coverImageKey: null },
    ]);
    prismaMock.document.findMany.mockResolvedValue([
      {
        id: "doc-orphan",
        projectId: "p-1",
        segmentId: "seg-deleted-cuid",
        kind: "PLANO",
        title: "Plano estructural",
        fileName: "e1.pdf",
        uploadedById: "u-res",
        createdAt: new Date("2026-12-14T15:00:00.000Z"),
      },
    ]);
    prismaMock.informe.findMany.mockResolvedValue([
      {
        id: "inf-orphan-both",
        projectId: "p-1",
        segmentId: "seg-deleted-cuid",
        partidaId: "pt-deleted-cuid",
        requestedById: "u-res",
        archetype: "OWNER",
        brief: "Informe de cierre",
        generatedAt: new Date("2026-12-14T14:30:00.000Z"),
        createdAt: new Date("2026-12-14T14:25:00.000Z"),
      },
      {
        id: "inf-live-seg-dead-pt",
        projectId: "p-1",
        segmentId: "seg-live",
        partidaId: "pt-deleted-cuid",
        requestedById: "u-res",
        archetype: "OWNER",
        brief: "Informe de bloque",
        generatedAt: new Date("2026-12-14T14:20:00.000Z"),
        createdAt: new Date("2026-12-14T14:15:00.000Z"),
      },
    ]);
    // Extra segment lookup resolves only the live segment; extra partida lookup returns [] (purged/deleted).
    prismaMock.segment.findMany.mockImplementation(async (args?: { where?: { id?: { in?: string[] } } }) => {
      if (args?.where?.id?.in) {
        return args.where.id.in.includes("seg-live") ? [{ id: "seg-live", name: "Bloque Vivo" }] : [];
      }
      return [];
    });
    prismaMock.partida.findMany.mockResolvedValue([]);

    const res = await loadActivityDashboard(admin, { now: NOW });

    const doc = res.movements.find((m) => m.id === "doc:doc-orphan")!;
    expect(doc.location?.segmentId).toBeNull();
    expect(doc.location?.segmentName).toBeNull();

    const infBoth = res.movements.find((m) => m.id === "inf:inf-orphan-both")!;
    expect(infBoth.location).toBeUndefined();

    const infLiveSeg = res.movements.find((m) => m.id === "inf:inf-live-seg-dead-pt")!;
    expect(infLiveSeg.location).toEqual({
      segmentId: "seg-live",
      segmentName: "Bloque Vivo",
      partidaId: null,
      partidaName: null,
    });

    // Tree contains no raw deleted CUIDs and rolls the orphaned plano into Planos de la obra.
    const serializedTree = JSON.stringify(res.tree);
    expect(serializedTree).not.toContain("seg-deleted-cuid");
    expect(serializedTree).not.toContain("pt-deleted-cuid");
    const obra = res.tree.find((n) => n.id === "p:p-1")!;
    expect(obra.children.some((c) => c.id === "pl:p-1")).toBe(true);
    expect(obra.children.some((c) => c.id === "s:seg-live")).toBe(true);
  });

  it("splits created vs completed partidas and created vs closed segments and orders informes by generatedAt desc", async () => {
    const admin = { id: "u-admin", companyId: "co-1", role: Role.ADMIN };
    prismaMock.project.findMany.mockResolvedValue([
      { id: "p-1", name: "Obra Uno", coverImageKey: null },
    ]);

    const oldCompletedPartida = {
      id: "pt-old-done",
      projectId: "p-1",
      segmentId: "seg-1",
      segment: { id: "seg-1", name: "Bloque 1" },
      name: "Partida Antigua Concluida Hoy",
      createdAt: new Date("2026-01-01T10:00:00.000Z"),
      completedAt: new Date("2026-12-14T15:30:00.000Z"),
      completedById: "u-sup",
    };
    const oldClosedSegment = {
      id: "seg-old-closed",
      projectId: "p-1",
      name: "Bloque Antiguo Cerrado Hoy",
      createdAt: new Date("2026-01-01T10:00:00.000Z"),
      closedAt: new Date("2026-12-14T15:00:00.000Z"),
      closedById: "u-sup",
    };

    prismaMock.partida.findMany.mockImplementation(async (args?: { where?: { completedAt?: unknown; createdAt?: unknown } }) => {
      if (args?.where?.completedAt) return [oldCompletedPartida];
      if (args?.where?.createdAt) return [];
      return [];
    });
    prismaMock.segment.findMany.mockImplementation(async (args?: { where?: { closedAt?: unknown; createdAt?: unknown } }) => {
      if (args?.where?.closedAt) return [oldClosedSegment];
      if (args?.where?.createdAt) return [];
      return [];
    });

    const res = await loadActivityDashboard(admin, { windowDays: 7, now: NOW });
    const expectedSince = new Date(NOW.getTime() - 7 * 86_400_000);

    // Partida queries split by timestamp with dedicated ordering.
    expect(prismaMock.partida.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { projectId: { in: ["p-1"] }, deletedAt: null, createdAt: { gte: expectedSince } },
        orderBy: { createdAt: "desc" },
        take: 201,
      }),
    );
    expect(prismaMock.partida.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { projectId: { in: ["p-1"] }, deletedAt: null, completedAt: { gte: expectedSince } },
        orderBy: { completedAt: "desc" },
        take: 201,
      }),
    );
    // Segment queries split by timestamp with dedicated ordering.
    expect(prismaMock.segment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { projectId: { in: ["p-1"] }, createdAt: { gte: expectedSince } },
        orderBy: { createdAt: "desc" },
        take: 201,
      }),
    );
    expect(prismaMock.segment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { projectId: { in: ["p-1"] }, closedAt: { gte: expectedSince } },
        orderBy: { closedAt: "desc" },
        take: 201,
      }),
    );
    // Informes ordered by generatedAt desc then createdAt desc.
    expect(prismaMock.informe.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ generatedAt: "desc" }, { createdAt: "desc" }],
        take: 201,
      }),
    );

    expect(res.movements.map((m) => m.id)).toContain("par-done:pt-old-done");
    expect(res.movements.map((m) => m.id)).toContain("seg-closed:seg-old-closed");
  });

  it("detects PER_SOURCE_LIMIT truncation via +1 fetch, slices to 200, and avoids folding quiet obras", async () => {
    const admin = { id: "u-admin", companyId: "co-1", role: Role.ADMIN };
    prismaMock.project.findMany.mockResolvedValue([
      { id: "p-1", name: "Obra Muy Activa", coverImageKey: null },
      { id: "p-2", name: "Obra Segunda", coverImageKey: null },
    ]);
    // Return 201 registros for p-1 to simulate truncation at PER_SOURCE_LIMIT (200).
    prismaMock.registro.findMany.mockResolvedValue(
      Array.from({ length: 201 }, (_, i) => ({
        id: `r-${i}`,
        text: `Registro ${i}`,
        category: "PROCESOS",
        authorId: "u-res",
        serverCreatedAt: new Date(NOW.getTime() - i * 1_000),
        replyToId: null,
        correctionOfId: null,
        partida: { id: "par-1", name: "Losa N2", projectId: "p-1", segmentId: null, segment: null },
        _count: { attachments: 0 },
      })),
    );

    const res = await loadActivityDashboard(admin, { now: NOW });

    expect(res.truncated.any).toBe(true);
    expect(res.truncated.byKind.registro).toBe(true);
    expect(res.truncated.byKind.documento).toBe(false);
    expect(res.summary.byKind.registro).toBe(200);
    // Because the source was truncated, p-2 must NOT be folded into a "quiet" ("obras sin movimiento") node.
    expect(res.tree.some((n) => n.id === "quiet")).toBe(false);
    expect(res.tree.some((n) => n.id === "p:p-2")).toBe(true);
  });

  it("retains today's completions/closures even when >200 newer created partidas/segments exist and flags estructura/solicitud truncation", async () => {
    const admin = { id: "u-admin", companyId: "co-1", role: Role.ADMIN };
    prismaMock.project.findMany.mockResolvedValue([
      { id: "p-1", name: "Obra Uno", coverImageKey: null },
    ]);

    const newerCreatedPartidas = Array.from({ length: 201 }, (_, i) => ({
      id: `pt-new-${i}`,
      projectId: "p-1",
      segmentId: null,
      segment: null,
      name: `Partida Nueva ${i}`,
      createdAt: new Date(NOW.getTime() - i * 1_000),
    }));
    const oldCompletedPartida = {
      id: "pt-old-done",
      projectId: "p-1",
      segmentId: null,
      segment: null,
      name: "Partida Antigua Concluida",
      completedAt: new Date(NOW.getTime() - 500),
      completedById: "u-sup",
    };

    prismaMock.partida.findMany.mockImplementation(async (args?: { where?: { completedAt?: unknown; createdAt?: unknown } }) => {
      if (args?.where?.createdAt) return newerCreatedPartidas;
      if (args?.where?.completedAt) return [oldCompletedPartida];
      return [];
    });
    prismaMock.changeRequest.findMany.mockImplementation(async (args?: { where?: { resolvedAt?: unknown } }) => {
      if (args?.where?.resolvedAt) {
        return Array.from({ length: 201 }, (_, i) => ({
          id: `cr-res-${i}`,
          projectId: "p-1",
          code: `SC-${i}`,
          kind: "CHANGE",
          severity: "IMPORTANT",
          status: "INTEGRATED",
          title: `Solicitud ${i}`,
          resolvedById: "u-sup",
          resolvedAt: new Date(NOW.getTime() - i * 1_000),
          segments: [],
          partidas: [],
        }));
      }
      return [];
    });

    const res = await loadActivityDashboard(admin, { windowDays: 7, now: NOW });

    expect(res.movements.some((m) => m.id === "par-done:pt-old-done")).toBe(true);
    expect(res.truncated.any).toBe(true);
    expect(res.truncated.byKind.estructura).toBe(true);
    expect(res.truncated.byKind.solicitud).toBe(true);
    expect(res.truncated.byKind.registro).toBe(false);
    expect(res.summary.byKind.solicitud).toBe(200);
  });
});

describe("ProjectSeen access checks", () => {
  it("refuses to write ProjectSeen when the user cannot access the project", async () => {
    prismaMock.project.findFirst.mockResolvedValue(null);
    const ok = await touchProjectSeen(
      { id: "u-res", companyId: "co-1", role: Role.RESIDENT },
      "p-forbidden",
    );
    expect(ok).toBe(false);
    expect(prismaMock.projectSeen.upsert).not.toHaveBeenCalled();
  });

  it("writes ProjectSeen when the user has access", async () => {
    prismaMock.project.findFirst.mockResolvedValue({ id: "p-allowed" });
    const ok = await touchProjectSeen(
      { id: "u-res", companyId: "co-1", role: Role.RESIDENT },
      "p-allowed",
      { now: NOW },
    );
    expect(ok).toBe(true);
    expect(prismaMock.project.findFirst).toHaveBeenCalledWith({
      where: {
        id: "p-allowed",
        companyId: "co-1",
        archivedAt: null,
        assignments: { some: { userId: "u-res" } },
      },
      select: { id: true },
    });
    expect(prismaMock.projectSeen.upsert).toHaveBeenCalledWith({
      where: { userId_projectId: { userId: "u-res", projectId: "p-allowed" } },
      create: { userId: "u-res", projectId: "p-allowed", seenAt: NOW },
      update: { seenAt: NOW },
    });
  });

  it("ignores archived projects even for ADMIN users", async () => {
    prismaMock.project.findFirst.mockResolvedValue(null);
    const ok = await touchProjectSeen(
      { id: "u-admin", companyId: "co-1", role: Role.ADMIN },
      "p-archived",
      { now: NOW },
    );
    expect(ok).toBe(false);
    expect(prismaMock.project.findFirst).toHaveBeenCalledWith({
      where: {
        id: "p-archived",
        companyId: "co-1",
        archivedAt: null,
      },
      select: { id: true },
    });
    expect(prismaMock.projectSeen.upsert).not.toHaveBeenCalled();
  });

  it("markAllAccessibleProjectsSeen updates only active accessible projects", async () => {
    prismaMock.project.findMany.mockResolvedValue([{ id: "p-1" }, { id: "p-2" }]);
    const count = await markAllAccessibleProjectsSeen(
      { id: "u-res", companyId: "co-1", role: Role.RESIDENT },
      NOW,
    );
    expect(count).toBe(2);
    expect(prismaMock.project.findMany).toHaveBeenCalledWith({
      where: {
        companyId: "co-1",
        archivedAt: null,
        assignments: { some: { userId: "u-res" } },
      },
      select: { id: true },
    });
    expect(prismaMock.projectSeen.upsert).toHaveBeenCalledTimes(2);
  });
});

describe("recordSiteVisit server action & prefetch safety", () => {
  it("is a no-op for blank projectId without querying the database", async () => {
    requireFreshSessionMock.mockResolvedValue({
      id: "u-res",
      companyId: "co-1",
      role: Role.RESIDENT,
    });
    const ok = await recordSiteVisit("   ");
    expect(ok).toBe(false);
    expect(prismaMock.project.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.projectSeen.upsert).not.toHaveBeenCalled();
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("re-verifies access server-side and refuses inaccessible or archived projects", async () => {
    requireFreshSessionMock.mockResolvedValue({
      id: "u-admin",
      companyId: "co-1",
      role: Role.ADMIN,
    });
    prismaMock.project.findFirst.mockResolvedValue(null);

    const ok = await recordSiteVisit("p-archived-or-other-tenant");
    expect(ok).toBe(false);
    expect(prismaMock.project.findFirst).toHaveBeenCalledWith({
      where: {
        id: "p-archived-or-other-tenant",
        companyId: "co-1",
        archivedAt: null,
      },
      select: { id: true },
    });
    expect(prismaMock.projectSeen.upsert).not.toHaveBeenCalled();
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("scopes RESIDENT visits via projectAccessWhere without wiping the client prefetch cache", async () => {
    requireFreshSessionMock.mockResolvedValue({
      id: "u-res",
      companyId: "co-1",
      role: Role.RESIDENT,
    });
    prismaMock.project.findFirst.mockResolvedValue({ id: "p-assigned" });

    const ok = await recordSiteVisit(" p-assigned ");
    expect(ok).toBe(true);
    expect(prismaMock.project.findFirst).toHaveBeenCalledWith({
      where: {
        id: "p-assigned",
        companyId: "co-1",
        archivedAt: null,
        assignments: { some: { userId: "u-res" } },
      },
      select: { id: true },
    });
    expect(prismaMock.projectSeen.upsert).toHaveBeenCalledTimes(1);
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("never calls touchProjectSeen during server render of project or partida layouts", () => {
    // Regression guard: Next.js prefetches visible <Link> targets on /app and
    // the sidebar, executing target layout server renders in the background.
    // Recording ProjectSeen during server render marks every site as seen on
    // dashboard load without the user opening any site.
    const layouts = [
      path.resolve(__dirname, "../src/app/app/projects/[id]/layout.tsx"),
      path.resolve(__dirname, "../src/app/app/partidas/[id]/layout.tsx"),
    ];
    for (const file of layouts) {
      const source = readFileSync(file, "utf8");
      expect(source).not.toMatch(/\btouchProjectSeen\s*\(/);
      expect(source).not.toMatch(/from\s+["']@\/lib\/activity\/seen["']/);
      expect(source).toContain("<MarkSiteSeen");
    }
  });

  it("records visits through POST /api/projects/[id]/seen without invoking a server action from MarkSiteSeen", async () => {
    const componentSource = readFileSync(
      path.resolve(__dirname, "../src/components/mark-site-seen.tsx"),
      "utf8",
    );
    expect(componentSource).toContain("/api/projects/");
    expect(componentSource).not.toContain("recordSiteVisit");

    requireFreshSessionMock.mockResolvedValue({
      id: "u-res",
      companyId: "co-1",
      role: Role.RESIDENT,
    });
    prismaMock.project.findFirst.mockResolvedValue({ id: "p-assigned" });

    const res = await markProjectSeenPost(new Request("http://localhost/api/projects/p-assigned/seen", { method: "POST" }), {
      params: Promise.resolve({ id: " p-assigned " }),
    });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true });
    expect(prismaMock.project.findFirst).toHaveBeenCalledWith({
      where: {
        id: "p-assigned",
        companyId: "co-1",
        archivedAt: null,
        assignments: { some: { userId: "u-res" } },
      },
      select: { id: true },
    });
    expect(prismaMock.projectSeen.upsert).toHaveBeenCalledTimes(1);
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("returns 401 from POST /api/projects/[id]/seen when unauthenticated", async () => {
    requireFreshSessionMock.mockRejectedValue(new Error("Unauthorized"));

    const res = await markProjectSeenPost(new Request("http://localhost/api/projects/p1/seen", { method: "POST" }), {
      params: Promise.resolve({ id: "p1" }),
    });
    expect(res.status).toBe(401);
    expect(prismaMock.projectSeen.upsert).not.toHaveBeenCalled();
  });
});
