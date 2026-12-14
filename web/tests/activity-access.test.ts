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

vi.mock("@/lib/db", () => ({ prisma: prismaMock }));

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

    // Registros exclude change-request integration markers and deleted partidas, and are bounded.
    expect(prismaMock.registro.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          serverCreatedAt: { gte: expectedSince },
          changeRequestId: null,
          partida: { deletedAt: null, projectId: { in: ["p-1", "p-2"] } },
        },
        take: 200,
      }),
    );

    // Documents, informes, signatures, partidas, segments all scoped to accessible projectIds.
    expect(prismaMock.document.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { projectId: { in: ["p-1", "p-2"] }, createdAt: { gte: expectedSince } },
        take: 200,
      }),
    );
    expect(prismaMock.signature.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          companyId: "co-1",
          signedAt: { gte: expectedSince },
          partida: { deletedAt: null, projectId: { in: ["p-1", "p-2"] } },
        },
        take: 200,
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
    expect(prismaMock.projectSeen.upsert).toHaveBeenCalledWith({
      where: { userId_projectId: { userId: "u-res", projectId: "p-allowed" } },
      create: { userId: "u-res", projectId: "p-allowed", seenAt: NOW },
      update: { seenAt: NOW },
    });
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
