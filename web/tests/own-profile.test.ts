import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";

const authMock = vi.hoisted(() => vi.fn());
const revalidatePathMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));
vi.mock("@/lib/storage", () => ({
  storage: {
    put: vi.fn(async (f: { contentType: string }) => ({ key: `own-${f.contentType.split("/")[1]}-test.png`, url: "x" })),
    get: vi.fn(),
  },
}));

import { updateOwnProfile, updateOwnProfileForm } from "@/app/actions/profile";
import { rejectedText } from "./helpers/user-message";

let companyId = "", adminId = "", supervisorId = "", residentId = "";

function png(name = "a.png") {
  return new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], name, { type: "image/png" });
}
function jpg() {
  return new File([new Uint8Array([0xff, 0xd8])], "a.jpg", { type: "image/jpeg" });
}
function fd(obj: Record<string, string | File>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(obj)) f.set(k, v);
  return f;
}
const asResident = () => authMock.mockResolvedValue({ user: { id: residentId, companyId, role: "RESIDENT" } });

beforeAll(async () => {
  const s = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  companyId = (await prisma.company.create({ data: { name: `Own Co ${s}` } })).id;
  adminId = (await prisma.user.create({ data: { email: `adm-${s}@x.do`, name: "Adm", role: "ADMIN", companyId, passwordHash: "x" } })).id;
  supervisorId = (await prisma.user.create({ data: { email: `sup-${s}@x.do`, name: "Sup", role: "SUPERVISOR", companyId, passwordHash: "x" } })).id;
  residentId = (await prisma.user.create({ data: { email: `res-${s}@x.do`, name: "Res", role: "RESIDENT", companyId, passwordHash: "x" } })).id;
});

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { companyId } });
  await prisma.user.deleteMany({ where: { companyId } });
  await prisma.company.deleteMany({ where: { id: companyId } });
});

describe("updateOwnProfile", () => {
  it("RESIDENT sets their own name, phone and firma", async () => {
    asResident();
    await updateOwnProfile(fd({ name: "  Rosa Pérez ", phone: "809-555-0199", signature: png("firma.png") }));
    const u = await prisma.user.findUniqueOrThrow({ where: { id: residentId } });
    expect(u.name).toBe("Rosa Pérez");
    expect(u.phone).toBe("809-555-0199");
    expect(u.signatureKey).toBeTruthy();
    const audits = await prisma.auditLog.findMany({ where: { targetId: residentId }, select: { action: true } });
    expect(audits.map((a) => a.action)).toEqual(expect.arrayContaining(["user.profile_update", "signature.added"]));
  });

  it("logs signature.replaced the second time", async () => {
    asResident();
    await updateOwnProfile(fd({ signature: png("firma2.png") }));
    const replaced = await prisma.auditLog.findFirst({ where: { targetId: residentId, action: "signature.replaced" } });
    expect(replaced).toBeTruthy();
  });

  it("ignores a userId in the form and only edits the caller", async () => {
    authMock.mockResolvedValue({ user: { id: supervisorId, companyId, role: "SUPERVISOR" } });
    await updateOwnProfile(fd({ userId: adminId, phone: "111" }));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: adminId } })).phone).not.toBe("111");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: supervisorId } })).phone).toBe("111");
  });

  it("rejects a blank name and keeps the old one", async () => {
    asResident();
    expect(await rejectedText(updateOwnProfile(fd({ name: "   " })))).toBe("Escribe tu nombre.");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: residentId } })).name).toBe("Rosa Pérez");
  });

  it("rejects a name over 80 characters", async () => {
    asResident();
    expect(await rejectedText(updateOwnProfile(fd({ name: "x".repeat(81) })))).toMatch(/80/);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: residentId } })).name).toBe("Rosa Pérez");
  });

  it("accepts a name of exactly 80 characters", async () => {
    asResident();
    await updateOwnProfile(fd({ name: "x".repeat(80) }));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: residentId } })).name).toBe("x".repeat(80));
  });

  it("rejects a non-PNG firma", async () => {
    asResident();
    expect(await rejectedText(updateOwnProfile(fd({ signature: jpg() })))).toMatch(/PNG/i);
  });

  it("leaves the name alone when only the firma is posted", async () => {
    asResident();
    await updateOwnProfile(fd({ signature: png("firma3.png") }));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: residentId } })).name).toBe("x".repeat(80));
  });

  it("revalidates the settings page and the app layout", async () => {
    asResident();
    revalidatePathMock.mockClear();
    await updateOwnProfile(fd({ phone: "809-555-0100" }));
    expect(revalidatePathMock).toHaveBeenCalledWith("/app/settings");
    expect(revalidatePathMock).toHaveBeenCalledWith("/app", "layout");
  });

  it("the form variant returns the sentence instead of throwing", async () => {
    asResident();
    expect(await updateOwnProfileForm(null, fd({ name: " " }))).toEqual({ error: "Escribe tu nombre." });
    expect(await updateOwnProfileForm(null, fd({ phone: "809-555-0101" }))).toBeNull();
  });

  it("rejects a zero-width-only name with nameRequired", async () => {
    asResident();
    const before = (await prisma.user.findUniqueOrThrow({ where: { id: residentId } })).name;
    expect(await rejectedText(updateOwnProfile(fd({ name: "\u200B\u200C\uFEFF" })))).toBe("Escribe tu nombre.");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: residentId } })).name).toBe(before);
  });

  it("collapses newlines and control characters in name to single spaces", async () => {
    asResident();
    await updateOwnProfile(fd({ name: "Rosa\nPérez" }));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: residentId } })).name).toBe("Rosa Pérez");

    await updateOwnProfile(fd({ name: "Rosa\u0000\tPérez\u200B" }));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: residentId } })).name).toBe("Rosa Pérez");
  });

  it("writes no audit row on a no-op save", async () => {
    asResident();
    const current = await prisma.user.findUniqueOrThrow({ where: { id: residentId } });
    const countBefore = await prisma.auditLog.count({ where: { targetId: residentId } });

    revalidatePathMock.mockClear();
    await updateOwnProfile(fd({ name: current.name, phone: current.phone ?? "" }));

    const countAfter = await prisma.auditLog.count({ where: { targetId: residentId } });
    expect(countAfter).toBe(countBefore);
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });
});
