import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { appendRegistro } from "@/lib/registro/append";
import { generateRegistrationCode } from "@/lib/project/registration-code";

const authMock = vi.hoisted(() => vi.fn());
const revalidatePathMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));

import { deletePartida, restorePartida, purgePartida } from "@/app/actions/partida-crud";
import { rejectedText } from "./helpers/user-message";

let companyId = "", adminId = "", managerId = "", projectId = "";

beforeAll(async () => {
  const s = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  companyId = (await prisma.company.create({ data: { name: `Del Co ${s}` } })).id;
  adminId = (await prisma.user.create({ data: { email: `a-${s}@x.do`, name: "A", role: "ADMIN", companyId, passwordHash: "x" } })).id;
  managerId = (await prisma.user.create({ data: { email: `m-${s}@x.do`, name: "M", role: "MANAGER", companyId, passwordHash: "x" } })).id;
  projectId = (await prisma.project.create({ data: { companyId, name: `Del Project ${s}`, registrationCode: generateRegistrationCode() } })).id;
});

afterAll(async () => {
  await prisma.notification.deleteMany({ where: { companyId } });
  await prisma.auditLog.deleteMany({ where: { companyId } });
  await prisma.registro.deleteMany({ where: { partida: { projectId } } });
  await prisma.partida.deleteMany({ where: { projectId } });
  await prisma.project.deleteMany({ where: { id: projectId } });
  await prisma.user.deleteMany({ where: { id: { in: [adminId, managerId] } } });
  await prisma.company.deleteMany({ where: { id: companyId } });
  await prisma.$disconnect();
});

beforeEach(() => { authMock.mockReset(); revalidatePathMock.mockReset(); });
function fd(partidaId: string) { const f = new FormData(); f.set("partidaId", partidaId); return f; }
const asAdmin = () => authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
const asManager = () => authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });

describe("partida soft delete (ADMIN only)", () => {
  it("admin deletePartida sets deletedAt + deletedById; restore clears them", async () => {
    asAdmin();
    const p = await prisma.partida.create({ data: { projectId, name: "to delete" } });
    await deletePartida(fd(p.id));
    let after = await prisma.partida.findUniqueOrThrow({ where: { id: p.id } });
    expect(after.deletedAt).not.toBeNull();
    expect(after.deletedById).toBe(adminId);
    await restorePartida(fd(p.id));
    after = await prisma.partida.findUniqueOrThrow({ where: { id: p.id } });
    expect(after.deletedAt).toBeNull();
    expect(after.deletedById).toBeNull();
  });

  it("manager cannot delete or restore (admin-only)", async () => {
    asManager();
    const p = await prisma.partida.create({ data: { projectId, name: "mgr cannot delete" } });
    await expect(deletePartida(fd(p.id))).rejects.toThrow();
    expect((await prisma.partida.findUniqueOrThrow({ where: { id: p.id } })).deletedAt).toBeNull();
    await expect(restorePartida(fd(p.id))).rejects.toThrow();
    await prisma.partida.delete({ where: { id: p.id } });
  });

  it("purge refuses when the partida has registros", async () => {
    asAdmin();
    const p = await prisma.partida.create({ data: { projectId, name: "with records" } });
    await appendRegistro({ partidaId: p.id, authorId: adminId, category: null, text: "x", progressPct: null, gpsLat: null, gpsLng: null, locationId: null, attachments: [] });
    expect(await rejectedText(purgePartida(fd(p.id)))).toMatch(/inalterable|registros/i);
    expect(await prisma.partida.count({ where: { id: p.id } })).toBe(1);
  });

  it("purge hard-deletes an empty partida (admin)", async () => {
    asAdmin();
    const p = await prisma.partida.create({ data: { projectId, name: "empty" } });
    await purgePartida(fd(p.id));
    expect(await prisma.partida.count({ where: { id: p.id } })).toBe(0);
  });

  it("manager cannot purge (admin-only)", async () => {
    asManager();
    const p = await prisma.partida.create({ data: { projectId, name: "empty2" } });
    await expect(purgePartida(fd(p.id))).rejects.toThrow();
    await prisma.partida.delete({ where: { id: p.id } });
  });

  it("rejects restoring an open partida into a closed block", async () => {
    asAdmin();
    const seg = await prisma.segment.create({
      data: { projectId, name: `ClosedRestore-${Date.now()}`, closedAt: new Date(), closedById: adminId },
    });
    const p = await prisma.partida.create({
      data: { projectId, segmentId: seg.id, name: "Deleted Open", deletedAt: new Date(), deletedById: adminId },
    });
    expect(await rejectedText(restorePartida(fd(p.id)))).toMatch(/cerrado/i);
    expect((await prisma.partida.findUniqueOrThrow({ where: { id: p.id } })).deletedAt).not.toBeNull();
    await prisma.partida.delete({ where: { id: p.id } });
    await prisma.segment.delete({ where: { id: seg.id } });
  });

  it("deletes an empty imported partida and leaves the import", async () => {
    asAdmin();
    const document = await prisma.document.create({
      data: {
        projectId,
        kind: "PRESUPUESTO",
        fileName: "presupuesto.xlsx",
        url: "/api/media/presupuesto.xlsx",
        sha256: "cd",
        fileType: "SPREADSHEET",
        uploadedById: adminId,
      },
    });
    const budgetImport = await prisma.budgetImport.create({
      data: { projectId, documentId: document.id, importedById: adminId, lineCount: 1 },
    });
    const p = await prisma.partida.create({
      data: { projectId, name: "Muro importado", budgetImportId: budgetImport.id, budgetCode: "1.01" },
    });
    try {
      await deletePartida(fd(p.id));
      const after = await prisma.partida.findUniqueOrThrow({ where: { id: p.id } });
      expect(after.deletedAt).not.toBeNull();
      expect(after.budgetImportId).toBe(budgetImport.id);
      expect(await prisma.budgetImport.count({ where: { id: budgetImport.id } })).toBe(1);
    } finally {
      await prisma.partida.delete({ where: { id: p.id } });
      await prisma.document.delete({ where: { id: document.id } });
    }
  });

  it("deletePartida and restorePartida are idempotent with a single audit entry on double submit", async () => {
    asAdmin();
    const p = await prisma.partida.create({ data: { projectId, name: "DoubleSubmit" } });
    await deletePartida(fd(p.id));
    await deletePartida(fd(p.id));
    expect(await prisma.auditLog.count({ where: { targetId: p.id, action: "partida.delete" } })).toBe(1);

    await restorePartida(fd(p.id));
    await restorePartida(fd(p.id));
    expect(await prisma.auditLog.count({ where: { targetId: p.id, action: "partida.restore" } })).toBe(1);
    await prisma.partida.delete({ where: { id: p.id } });
  });
});
