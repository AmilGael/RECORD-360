import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { generateRegistrationCode } from "@/lib/project/registration-code";

const authMock = vi.hoisted(() => vi.fn());
let putCount = 0;
const storagePut = vi.hoisted(() => vi.fn());
const storageRemove = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/storage", () => ({ storage: { put: storagePut, get: vi.fn(), remove: storageRemove } }));

import { updateCompanySeal, updateOwnProfile } from "@/app/actions/profile";
import { makeFixtureFile } from "./helpers/fixtures";

let companyId = "", adminId = "", projectId = "";

function fd(obj: Record<string, File>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(obj)) f.set(k, v);
  return f;
}

beforeAll(async () => {
  const s = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  companyId = (await prisma.company.create({ data: { name: `Replaced Co ${s}`, sealKey: "seal-old.png" } })).id;
  adminId = (await prisma.user.create({
    data: {
      email: `adm-repl-${s}@x.do`, name: "Adm", role: "ADMIN", companyId, passwordHash: "x",
      photoKey: "photo-old.png", signatureKey: "sig-old.png",
    },
  })).id;
  projectId = (await prisma.project.create({ data: { companyId, name: "Obra", registrationCode: generateRegistrationCode() } })).id;
});

afterAll(async () => {
  await prisma.informe.deleteMany({ where: { projectId } });
  await prisma.project.deleteMany({ where: { companyId } });
  await prisma.auditLog.deleteMany({ where: { companyId } });
  await prisma.user.deleteMany({ where: { companyId } });
  await prisma.company.deleteMany({ where: { id: companyId } });
});

beforeEach(() => {
  authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
  storagePut.mockImplementation(async () => ({ key: `new-${++putCount}.png`, url: "x" }));
  storageRemove.mockClear();
});

describe("replaced identity images are removed from storage after the update", () => {
  it("removes the old photo but keeps the old firma", async () => {
    await updateOwnProfile(fd({ photo: makeFixtureFile("p.png", "image/png"), signature: makeFixtureFile("s.png", "image/png") }));
    const u = await prisma.user.findUniqueOrThrow({ where: { id: adminId } });
    expect(u.photoKey).toMatch(/^new-/);
    expect(u.signatureKey).toMatch(/^new-/);
    expect(storageRemove).toHaveBeenCalledWith("photo-old.png");
    // Firmas are never deleted: a concurrently created informe may snapshot the old key.
    expect(storageRemove).not.toHaveBeenCalledWith("sig-old.png");
  });

  it("keeps an old firma that an informe still renders with", async () => {
    const current = (await prisma.user.findUniqueOrThrow({ where: { id: adminId } })).signatureKey!;
    await prisma.informe.create({
      data: {
        projectId, requestedById: adminId, requesterName: "Adm", requesterSignatureKey: current,
        brief: "b", contentMd: "c", model: "m",
      },
    });
    await updateOwnProfile(fd({ signature: makeFixtureFile("s2.png", "image/png") }));
    expect(storageRemove).not.toHaveBeenCalledWith(current);
  });

  it("removes the previous company seal", async () => {
    await updateCompanySeal(fd({ seal: makeFixtureFile("seal.png", "image/png") }));
    const co = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
    expect(co.sealKey).toMatch(/^new-/);
    expect(storageRemove).toHaveBeenCalledWith("seal-old.png");
  });
});
