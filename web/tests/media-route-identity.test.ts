import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";
import { prisma } from "@/lib/db";
import { generateRegistrationCode } from "@/lib/project/registration-code";

const authMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/storage", () => ({
  storage: {
    put: vi.fn(),
    get: vi.fn(async () => Readable.from([Buffer.from([0x89, 0x50])])),
  },
}));

import { GET } from "@/app/api/media/[key]/route";

let companyId = "", otherCompanyId = "", adminId = "", managerId = "", outsiderId = "", residentId = "", resident2Id = "";
let superadminId = "";
const COVER_KEY = "r1cover-test.png";
const PHOTO_KEY = "r1photo-test.png";
const SEAL_KEY = "r1seal-test.png";
const SIG_KEY = "r1sig-res1-test.png";
const ADMIN_SIG_KEY = "r1sig-admin-test.png";
const SUPER_SIG_KEY = "r1sig-super-test.png";

function req(key: string) {
  return [new Request(`http://test/api/media/${key}`), { params: Promise.resolve({ key }) }] as const;
}

beforeAll(async () => {
  const s = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  companyId = (await prisma.company.create({ data: { name: `Media Co ${s}`, sealKey: SEAL_KEY } })).id;
  otherCompanyId = (await prisma.company.create({ data: { name: `Other Co ${s}` } })).id;
  adminId = (await prisma.user.create({ data: { email: `adm-${s}@x.do`, name: "Adm", role: "ADMIN", companyId, passwordHash: "x", photoKey: PHOTO_KEY, signatureKey: ADMIN_SIG_KEY } })).id;
  superadminId = (await prisma.user.create({ data: { email: `sup-${s}@x.do`, name: "Sup", role: "SUPERADMIN", companyId, passwordHash: "x", signatureKey: SUPER_SIG_KEY } })).id;
  managerId = (await prisma.user.create({ data: { email: `mgr-${s}@x.do`, name: "Mgr", role: "MANAGER", companyId, passwordHash: "x" } })).id;
  residentId = (await prisma.user.create({ data: { email: `res-${s}@x.do`, name: "Res", role: "RESIDENT", companyId, passwordHash: "x", signatureKey: SIG_KEY } })).id;
  resident2Id = (await prisma.user.create({ data: { email: `res2-${s}@x.do`, name: "Res2", role: "RESIDENT", companyId, passwordHash: "x" } })).id;
  outsiderId = (await prisma.user.create({ data: { email: `out-${s}@x.do`, name: "Out", role: "ADMIN", companyId: otherCompanyId, passwordHash: "x" } })).id;
  await prisma.project.create({ data: { companyId, name: `Media Obra ${s}`, registrationCode: generateRegistrationCode(), coverImageKey: COVER_KEY } });
});

afterAll(async () => {
  await prisma.project.deleteMany({ where: { companyId } });
  await prisma.user.deleteMany({ where: { companyId: { in: [companyId, otherCompanyId] } } });
  await prisma.company.deleteMany({ where: { id: { in: [companyId, otherCompanyId] } } });
});

describe("media route serves identity images with tenant scoping and security headers", () => {
  it("company member sees the project cover with locked-down CSP and private, no-cache", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const res = await GET(...req(COVER_KEY));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; frame-ancestors 'none'; sandbox");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("strict-transport-security")).toContain("max-age=");
    expect(res.headers.get("cache-control")).toBe("private, no-cache");
  });
  it("outsider company gets 404 for the cover with security headers", async () => {
    authMock.mockResolvedValue({ user: { id: outsiderId, companyId: otherCompanyId, role: "ADMIN" } });
    const res = await GET(...req(COVER_KEY));
    expect(res.status).toBe(404);
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("strict-transport-security")).toContain("max-age=");
  });
  it("unauthenticated request gets 401 with security headers", async () => {
    authMock.mockResolvedValue(null);
    const res = await GET(...req(COVER_KEY));
    expect(res.status).toBe(401);
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("strict-transport-security")).toContain("max-age=");
  });
  it("company member sees a colleague's photo and the company seal", async () => {
    authMock.mockResolvedValue({ user: { id: residentId, companyId, role: "RESIDENT" } });
    expect((await GET(...req(PHOTO_KEY))).status).toBe(200);
    expect((await GET(...req(SEAL_KEY))).status).toBe(200);
  });
  it("signatureKey is served only to the owner or ADMIN/MANAGER of the company with private, no-store", async () => {
    // Owner can view own signature
    authMock.mockResolvedValue({ user: { id: residentId, companyId, role: "RESIDENT" } });
    const own = await GET(...req(SIG_KEY));
    expect(own.status).toBe(200);
    expect(own.headers.get("cache-control")).toBe("private, no-store");

    // ADMIN and MANAGER of same company can view it
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    expect((await GET(...req(SIG_KEY))).status).toBe(200);
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    expect((await GET(...req(SIG_KEY))).status).toBe(200);

    // Peer RESIDENT in the SAME company gets 404
    authMock.mockResolvedValue({ user: { id: resident2Id, companyId, role: "RESIDENT" } });
    expect((await GET(...req(SIG_KEY))).status).toBe(404);

    // Outsider ADMIN gets 404
    authMock.mockResolvedValue({ user: { id: outsiderId, companyId: otherCompanyId, role: "ADMIN" } });
    expect((await GET(...req(SIG_KEY))).status).toBe(404);
  });
  it("a MANAGER cannot fetch an ADMIN's firma, and nobody but its owner fetches a SUPERADMIN's", async () => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    expect((await GET(...req(ADMIN_SIG_KEY))).status).toBe(404);
    expect((await GET(...req(SUPER_SIG_KEY))).status).toBe(404);

    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    expect((await GET(...req(ADMIN_SIG_KEY))).status).toBe(200);
    expect((await GET(...req(SUPER_SIG_KEY))).status).toBe(404);

    authMock.mockResolvedValue({ user: { id: superadminId, companyId, role: "SUPERADMIN" } });
    expect((await GET(...req(SUPER_SIG_KEY))).status).toBe(200);
  });

  it("outsider gets 404 for photo and seal", async () => {
    authMock.mockResolvedValue({ user: { id: outsiderId, companyId: otherCompanyId, role: "ADMIN" } });
    expect((await GET(...req(PHOTO_KEY))).status).toBe(404);
    expect((await GET(...req(SEAL_KEY))).status).toBe(404);
  });
});
