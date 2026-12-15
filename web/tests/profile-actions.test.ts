import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";

const authMock = vi.hoisted(() => vi.fn());
const revalidatePathMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));
vi.mock("@/lib/storage", () => ({
  storage: {
    put: vi.fn(async (f: { contentType: string }) => ({ key: `prof-${f.contentType.split("/")[1]}-test.png`, url: "x" })),
    get: vi.fn(),
  },
}));

import { updateUserProfile, updateCompanySeal } from "@/app/actions/profile";
import { rejectedText } from "./helpers/user-message";
import { dictionaries } from "@/i18n/dictionaries";
import { makeFixtureFile } from "./helpers/fixtures";

let companyId = "", otherCompanyId = "", adminId = "", managerId = "", residentId = "", outsiderId = "";

function png(name = "a.png") {
  return makeFixtureFile(name, "image/png");
}
function jpg() {
  return makeFixtureFile("a.jpg", "image/jpeg");
}

beforeAll(async () => {
  const s = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  companyId = (await prisma.company.create({ data: { name: `Prof Co ${s}` } })).id;
  otherCompanyId = (await prisma.company.create({ data: { name: `Prof Other ${s}` } })).id;
  adminId = (await prisma.user.create({ data: { email: `adm-${s}@x.do`, name: "Adm", role: "ADMIN", companyId, passwordHash: "x" } })).id;
  managerId = (await prisma.user.create({ data: { email: `mgr-${s}@x.do`, name: "Mgr", role: "MANAGER", companyId, passwordHash: "x" } })).id;
  residentId = (await prisma.user.create({ data: { email: `res-${s}@x.do`, name: "Res", role: "RESIDENT", companyId, passwordHash: "x" } })).id;
  outsiderId = (await prisma.user.create({ data: { email: `out-${s}@x.do`, name: "Out", role: "ADMIN", companyId: otherCompanyId, passwordHash: "x" } })).id;
});

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { companyId: { in: [companyId, otherCompanyId] } } });
  await prisma.user.deleteMany({ where: { companyId: { in: [companyId, otherCompanyId] } } });
  await prisma.company.deleteMany({ where: { id: { in: [companyId, otherCompanyId] } } });
});

function fd(obj: Record<string, string | File>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(obj)) f.set(k, v);
  return f;
}

describe("updateUserProfile", () => {
  it("MANAGER sets phone, photo and firma for a member", async () => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    await updateUserProfile(fd({ userId: residentId, phone: "809-555-0101", photo: jpg(), signature: png("firma.png") }));
    const u = await prisma.user.findUniqueOrThrow({ where: { id: residentId } });
    expect(u.phone).toBe("809-555-0101");
    expect(u.photoKey).toBeTruthy();
    expect(u.signatureKey).toBeTruthy();
  });
  it("rejects a non-PNG firma", async () => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    expect(await rejectedText(updateUserProfile(fd({ userId: residentId, signature: jpg() })))).toMatch(/PNG/i);
  });
  it("RESIDENT cannot edit profiles", async () => {
    authMock.mockResolvedValue({ user: { id: residentId, companyId, role: "RESIDENT" } });
    await expect(updateUserProfile(fd({ userId: residentId, phone: "x" }))).rejects.toThrow(/Forbidden/);
  });
  it("cannot edit a user from another company", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    await expect(updateUserProfile(fd({ userId: outsiderId, phone: "x" }))).rejects.toThrow(/Forbidden/);
  });

  it("writes a 'signature.added' audit the first time a firma is uploaded, then 'signature.replaced' next time", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const fresh = (await prisma.user.create({ data: { email: `fresh-${Date.now()}@x.do`, name: "Fresh", role: "RESIDENT", companyId, passwordHash: "x" } })).id;
    await updateUserProfile(fd({ userId: fresh, signature: png("first.png") }));
    const added = await prisma.auditLog.findFirst({ where: { companyId, targetId: fresh, action: "signature.added" } });
    expect(added).toBeTruthy();

    await updateUserProfile(fd({ userId: fresh, signature: png("second.png") }));
    const replaced = await prisma.auditLog.findFirst({ where: { companyId, targetId: fresh, action: "signature.replaced" } });
    expect(replaced).toBeTruthy();
  });

  it("does NOT clear an existing signature when an unrelated field (phone) is updated without a new file", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const target = (await prisma.user.create({ data: { email: `keep-${Date.now()}@x.do`, name: "Keep Sig", role: "RESIDENT", companyId, passwordHash: "x", signatureKey: "existing-sig.png" } })).id;
    await updateUserProfile(fd({ userId: target, phone: "809-000-0000" }));
    const u = await prisma.user.findUniqueOrThrow({ where: { id: target } });
    expect(u.signatureKey).toBe("existing-sig.png");
    expect(u.phone).toBe("809-000-0000");
  });

  it("allows an ADMIN to set a signature for a not-yet-activated (unverified) user", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const unactivated = (await prisma.user.create({ data: { email: `unact-${Date.now()}@x.do`, name: "Unactivated", role: "RESIDENT", companyId, passwordHash: "x" } })).id;
    const before = await prisma.user.findUniqueOrThrow({ where: { id: unactivated } });
    expect(before.emailVerifiedAt).toBeNull();
    revalidatePathMock.mockClear();
    await updateUserProfile(fd({ userId: unactivated, signature: png("firma-unact.png") }));
    const after = await prisma.user.findUniqueOrThrow({ where: { id: unactivated } });
    expect(after.signatureKey).toBeTruthy();
    expect(revalidatePathMock).toHaveBeenCalledWith("/app/admin");
    expect(revalidatePathMock).toHaveBeenCalledWith("/app/settings");
  });

  it("serializes concurrent first-time firma uploads into one signature.added and one signature.replaced", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const target = (await prisma.user.create({
      data: { email: `race-${Date.now()}-${Math.random().toString(16).slice(2)}@x.do`, name: "Race", role: "RESIDENT", companyId, passwordHash: "x" },
    })).id;

    await Promise.all([
      updateUserProfile(fd({ userId: target, signature: png("race1.png") })),
      updateUserProfile(fd({ userId: target, signature: png("race2.png") })),
    ]);

    const actions = (
      await prisma.auditLog.findMany({
        where: { companyId, targetId: target, action: { in: ["signature.added", "signature.replaced"] } },
        select: { action: true },
      })
    ).map((a) => a.action).sort();
    expect(actions).toEqual(["signature.added", "signature.replaced"]);
  });

  it("forbids MANAGER from changing an ADMIN signature or profile", async () => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    await expect(updateUserProfile(fd({ userId: adminId, signature: png("forged.png") }))).rejects.toThrow(/Forbidden/);
    await expect(updateUserProfile(fd({ userId: adminId, phone: "809-999-9999" }))).rejects.toThrow(/Forbidden/);
  });

  it("forbids one ADMIN from replacing another ADMIN's firma, but allows their own", async () => {
    const s = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const peer = await prisma.user.create({
      data: { email: `peer-${s}@x.do`, name: "Peer", role: "ADMIN", companyId, passwordHash: "x" },
    });
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    expect(await rejectedText(updateUserProfile(fd({ userId: peer.id, signature: png("forged.png") })))).toBe(
      dictionaries.es.serverErrors.cannotChangeAdminFirma,
    );
    expect((await prisma.user.findUniqueOrThrow({ where: { id: peer.id } })).signatureKey).toBeNull();

    // A peer's phone is not a signing credential, so it stays editable.
    await updateUserProfile(fd({ userId: peer.id, phone: "809-222-2222" }));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: peer.id } })).phone).toBe("809-222-2222");

    authMock.mockResolvedValue({ user: { id: peer.id, companyId, role: "ADMIN" } });
    await updateUserProfile(fd({ userId: peer.id, signature: png("own.png") }));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: peer.id } })).signatureKey).toBeTruthy();
  });

  it("forbids editing a SUPERADMIN or a disabled target", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const s = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const superAdmin = await prisma.user.create({
      data: { email: `sa-${s}@x.do`, name: "SA", role: "SUPERADMIN", companyId, passwordHash: "x" },
    });
    const disabled = await prisma.user.create({
      data: { email: `dis-${s}@x.do`, name: "Dis", role: "RESIDENT", companyId, passwordHash: "x", disabledAt: new Date() },
    });
    await expect(updateUserProfile(fd({ userId: superAdmin.id, signature: png("sa.png") }))).rejects.toThrow(/Forbidden/);
    await expect(updateUserProfile(fd({ userId: disabled.id, phone: "809-111-1111" }))).rejects.toThrow(/Forbidden/);
  });
});

describe("updateCompanySeal", () => {
  it("ADMIN uploads a PNG seal", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    await updateCompanySeal(fd({ seal: png("sello.png") }));
    const c = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
    expect(c.sealKey).toBeTruthy();
  });
  it("MANAGER cannot set the seal (ADMIN-only)", async () => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    await expect(updateCompanySeal(fd({ seal: png() }))).rejects.toThrow(/Forbidden/);
  });
  it("rejects a JPEG seal", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    expect(await rejectedText(updateCompanySeal(fd({ seal: jpg() })))).toMatch(/PNG/i);
  });
});
