import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";

const authMock = vi.hoisted(() => vi.fn());
const revalidatePathMock = vi.hoisted(() => vi.fn());
const storagePut = vi.hoisted(() => vi.fn(async () => ({ key: "cover-test.png", url: "/api/media/cover-test.png" })));
const storageRemove = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));
vi.mock("@/lib/storage", () => ({
  storage: {
    put: storagePut,
    get: vi.fn(),
    remove: storageRemove,
  },
}));

import { createProject, updateProjectCover } from "@/app/actions/admin";
import { generateRegistrationCode } from "@/lib/project/registration-code";
import { makeFixtureFile } from "./helpers/fixtures";

describe("createProject stores a cover image when provided", () => {
  let companyId = "", adminId = "";
  beforeAll(async () => {
    const s = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    companyId = (await prisma.company.create({ data: { name: `Cover Co ${s}` } })).id;
    adminId = (await prisma.user.create({ data: { email: `adm-${s}@x.do`, name: "Adm", role: "ADMIN", companyId, passwordHash: "x" } })).id;
  });
  afterAll(async () => {
    await prisma.project.deleteMany({ where: { companyId } });
    await prisma.user.deleteMany({ where: { companyId } });
    await prisma.company.delete({ where: { id: companyId } });
  });

  it("stores a cover image when provided", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const fd = new FormData();
    fd.set("name", "Obra con Portada");
    fd.set("cover", makeFixtureFile("c.png", "image/png"));
    await createProject(fd);
    const p = await prisma.project.findFirstOrThrow({ where: { companyId, name: "Obra con Portada" } });
    expect(p.coverImageKey).toBe("cover-test.png");
  });
});

describe("updateProjectCover", () => {
  let companyId = "", adminId = "", managerId = "", projectId = "";
  beforeAll(async () => {
    const s = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    companyId = (await prisma.company.create({ data: { name: `Cover Upd Co ${s}` } })).id;
    adminId = (await prisma.user.create({ data: { email: `adm-u-${s}@x.do`, name: "Adm", role: "ADMIN", companyId, passwordHash: "x" } })).id;
    managerId = (await prisma.user.create({ data: { email: `mgr-u-${s}@x.do`, name: "Mgr", role: "MANAGER", companyId, passwordHash: "x" } })).id;
    projectId = (await prisma.project.create({
      data: { companyId, name: "Obra Portada", registrationCode: generateRegistrationCode(), coverImageKey: "old-cover.png" },
    })).id;
  });
  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { companyId } });
    await prisma.project.deleteMany({ where: { companyId } });
    await prisma.user.deleteMany({ where: { companyId } });
    await prisma.company.delete({ where: { id: companyId } });
  });

  function form() {
    const fd = new FormData();
    fd.set("projectId", projectId);
    fd.set("cover", makeFixtureFile("c.png", "image/png"));
    return fd;
  }

  it("refuses a MANAGER and leaves the cover alone", async () => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    await expect(updateProjectCover(form())).rejects.toThrow(/Forbidden/);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: projectId } })).coverImageKey).toBe("old-cover.png");
  });

  it("lets an ADMIN replace it, audits the change and removes the old object", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    storagePut.mockResolvedValueOnce({ key: "new-cover.png", url: "/api/media/new-cover.png" });
    storageRemove.mockClear();
    await updateProjectCover(form());
    expect((await prisma.project.findUniqueOrThrow({ where: { id: projectId } })).coverImageKey).toBe("new-cover.png");
    expect(await prisma.auditLog.count({ where: { targetId: projectId, action: "project.cover_updated" } })).toBe(1);
    expect(storageRemove).toHaveBeenCalledWith("old-cover.png");
  });

  it("keeps the update when removing the old object fails", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    storagePut.mockResolvedValueOnce({ key: "newer-cover.png", url: "/api/media/newer-cover.png" });
    storageRemove.mockRejectedValueOnce(new Error("bucket down"));
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    await updateProjectCover(form());
    expect((await prisma.project.findUniqueOrThrow({ where: { id: projectId } })).coverImageKey).toBe("newer-cover.png");
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
  });
});
