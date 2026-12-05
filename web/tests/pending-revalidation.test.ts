import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { generateRegistrationCode } from "@/lib/project/registration-code";

// R-06: the Pendientes count sits in the shared /app layout, so whatever adds or
// removes a waiting item has to invalidate the layout, not just the /app page.

const authMock = vi.hoisted(() => vi.fn());
const revalidatePathMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));

import { archiveProject, createPartida, restoreProject } from "@/app/actions/admin";
import { deletePartida, restorePartida } from "@/app/actions/partida-crud";

let companyId = "", adminId = "", projectId = "", partidaId = "";

function fd(entries: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.set(k, v);
  return f;
}

beforeAll(async () => {
  const s = `reval-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  companyId = (await prisma.company.create({ data: { name: `RV Co ${s}` } })).id;
  adminId = (await prisma.user.create({ data: { email: `${s}@x.do`, name: "Admin", role: "ADMIN", companyId, passwordHash: "x" } })).id;
  projectId = (await prisma.project.create({ data: { companyId, name: `RV Obra ${s}`, registrationCode: generateRegistrationCode() } })).id;
  partidaId = (await prisma.partida.create({ data: { projectId, name: "Existente", dueDate: new Date("2020-01-01T00:00:00Z") } })).id;
});

afterAll(async () => {
  await prisma.notification.deleteMany({ where: { companyId } });
  await prisma.auditLog.deleteMany({ where: { companyId } });
  await prisma.partida.deleteMany({ where: { projectId } });
  await prisma.project.delete({ where: { id: projectId } });
  await prisma.user.delete({ where: { id: adminId } });
  await prisma.company.delete({ where: { id: companyId } });
  await prisma.$disconnect();
});

beforeEach(() => {
  authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
  revalidatePathMock.mockReset();
});

describe("actions that change the Pendientes count invalidate the app layout", () => {
  it.each([
    ["creating a past-due partida", () => createPartida(fd({ projectId, name: "Atrasada", dueDate: "2020-01-01" }))],
    ["deleting a partida", () => deletePartida(fd({ partidaId }))],
    ["restoring a partida", () => restorePartida(fd({ partidaId }))],
    ["archiving an obra", () => archiveProject(fd({ projectId }))],
    ["restoring an obra", () => restoreProject(fd({ projectId }))],
  ])("%s", async (_what, act) => {
    await act();
    expect(revalidatePathMock).toHaveBeenCalledWith("/app", "layout");
  });
});
