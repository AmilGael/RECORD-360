import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { generateRegistrationCode } from "@/lib/project/registration-code";

const authMock = vi.hoisted(() => vi.fn());
const revalidatePathMock = vi.hoisted(() => vi.fn());
const storagePut = vi.hoisted(() => vi.fn());
const storageGetRange = vi.hoisted(() => vi.fn());
const storageStat = vi.hoisted(() => vi.fn());
const storageRemove = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));
vi.mock("@/lib/storage", () => ({
  storage: { put: storagePut, get: vi.fn(), getRange: storageGetRange, stat: storageStat, remove: storageRemove },
}));

import { createDocument, registerDocument, setDocumentThumbnail } from "@/app/actions/documents";
import { issueUploadGrant } from "@/lib/uploads/grant";
import { makeFixtureBuffer, makeFixtureFile } from "./helpers/fixtures";
import { contentTypeForKey } from "@/lib/storage/mime";

let companyId = "", otherCompanyId = "", adminId = "", residentId = "", otherAdminId = "", projectId = "", otherProjectId = "", segmentId = "";

beforeAll(async () => {
  const s = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const company = await prisma.company.create({ data: { name: `Doc Co ${s}` } });
  companyId = company.id;
  otherCompanyId = (await prisma.company.create({ data: { name: `Doc Other ${s}` } })).id;
  adminId = (await prisma.user.create({ data: { email: `adm-${s}@x.do`, name: "Adm", role: "ADMIN", companyId, passwordHash: "x" } })).id;
  residentId = (await prisma.user.create({ data: { email: `res-${s}@x.do`, name: "Res", role: "RESIDENT", companyId, passwordHash: "x" } })).id;
  otherAdminId = (await prisma.user.create({ data: { email: `oadm-${s}@x.do`, name: "OAdm", role: "ADMIN", companyId: otherCompanyId, passwordHash: "x" } })).id;
  projectId = (await prisma.project.create({ data: { companyId, name: `Doc Project ${s}`, registrationCode: generateRegistrationCode() } })).id;
  otherProjectId = (await prisma.project.create({ data: { companyId: otherCompanyId, name: `Doc Other Project ${s}`, registrationCode: generateRegistrationCode() } })).id;
  segmentId = (await prisma.segment.create({ data: { projectId, name: "Doc Bloque" } })).id;
});

afterAll(async () => {
  await prisma.document.deleteMany({ where: { projectId: { in: [projectId, otherProjectId] } } });
  await prisma.projectAssignment.deleteMany({ where: { projectId: { in: [projectId, otherProjectId] } } });
  await prisma.segment.deleteMany({ where: { id: segmentId } });
  await prisma.project.deleteMany({ where: { id: { in: [projectId, otherProjectId] } } });
  await prisma.user.deleteMany({ where: { id: { in: [adminId, residentId, otherAdminId] } } });
  await prisma.company.deleteMany({ where: { id: { in: [companyId, otherCompanyId] } } });
  await prisma.$disconnect();
});

beforeEach(() => {
  authMock.mockReset(); revalidatePathMock.mockReset(); storagePut.mockReset();
  storageGetRange.mockReset(); storageStat.mockReset(); storageRemove.mockReset();
  storagePut.mockResolvedValue({ key: "plano.pdf", url: "/api/media/plano.pdf" });
  storageRemove.mockResolvedValue(undefined);
  storageGetRange.mockImplementation(async (k: string) => {
    const ct = contentTypeForKey(k) ?? "application/pdf";
    return makeFixtureBuffer(ct);
  });
  storageStat.mockImplementation(async (k: string) => {
    const ct = contentTypeForKey(k) ?? "application/pdf";
    return { size: makeFixtureBuffer(ct).length };
  });
});

function makePngHeader(width: number, height: number): Buffer {
  const buf = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

function fdWithFile() {
  const fd = new FormData();
  fd.set("projectId", projectId);
  fd.set("title", "Planta arquitectónica");
  fd.append("file", makeFixtureFile("plano.pdf", "application/pdf"));
  return fd;
}

describe("createDocument", () => {
  it("stores a PLANO document for an admin", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const res = await createDocument(null, fdWithFile());
    expect(res.ok).toBe(true);
    const doc = await prisma.document.findFirstOrThrow({ where: { projectId, title: "Planta arquitectónica" } });
    expect(doc.kind).toBe("PLANO");
    expect(doc.fileType).toBe("PDF");
    expect(doc.url).toBe("/api/media/plano.pdf");
    expect(doc.fileName).toBe("plano.pdf");
  });
  it("stores a fallback thumbnail and the original file name", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    storagePut
      .mockResolvedValueOnce({ key: "plano.pdf", url: "/api/media/plano.pdf" })
      .mockResolvedValueOnce({ key: "thumb.webp", url: "/api/media/thumb.webp" });
    const fd = fdWithFile();
    fd.set("title", "Con miniatura");
    fd.set("thumb", makeFixtureFile("thumb.webp", "image/webp"));
    const res = await createDocument(null, fd);
    expect(res.ok).toBe(true);
    const doc = await prisma.document.findFirstOrThrow({ where: { projectId, title: "Con miniatura" } });
    expect(doc.fileName).toBe("plano.pdf");
    expect(doc.thumbKey).toBe("thumb.webp");
    expect(doc.url).toBe("/api/media/plano.pdf");
    expect(storagePut).toHaveBeenCalledTimes(2);
  });
  it("rejects an unassigned resident", async () => {
    authMock.mockResolvedValue({ user: { id: residentId, companyId, role: "RESIDENT" } });
    const res = await createDocument(null, fdWithFile());
    expect(res.ok).toBe(false);
  });
  it("stores a PLANO document for an assigned resident", async () => {
    await prisma.projectAssignment.create({
      data: { projectId, userId: residentId, role: "RESIDENT" },
    });
    authMock.mockResolvedValue({ user: { id: residentId, companyId, role: "RESIDENT" } });

    const res = await createDocument(null, fdWithFile());

    expect(res.ok).toBe(true);
    const doc = await prisma.document.findFirstOrThrow({ where: { projectId, uploadedById: residentId } });
    expect(doc.fileType).toBe("PDF");
  });
  it("stores a scoped Planos Actualizados document for a bloque", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const fd = fdWithFile();
    fd.set("segmentId", segmentId);
    fd.set("kind", "PLANO_ACTUALIZADO");

    const res = await createDocument(null, fd);

    expect(res.ok).toBe(true);
    const doc = await prisma.document.findFirstOrThrow({ where: { projectId, segmentId, kind: "PLANO_ACTUALIZADO" } });
    expect(doc.title).toBe("Planta arquitectónica");
  });
  it("rejects when no file is provided", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const fd = new FormData(); fd.set("projectId", projectId);
    const res = await createDocument(null, fd);
    expect(res.ok).toBe(false);
  });
});

function fdForRegister(grant: { key: string; fileType: string; exp: number; token: string }) {
  const fd = new FormData();
  fd.set("projectId", projectId);
  fd.set("title", "Plano directo");
  fd.set("kind", "PLANO");
  fd.set("key", grant.key);
  fd.set("fileType", grant.fileType);
  fd.set("exp", String(grant.exp));
  fd.set("token", grant.token);
  fd.set("sha256", "f".repeat(64));
  return fd;
}

describe("registerDocument", () => {
  const key = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.pdf";
  it("records a directly-uploaded PLANO for an admin holding a valid grant", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const grant = issueUploadGrant(adminId, projectId, key, "PDF");
    const res = await registerDocument(null, fdForRegister(grant));
    expect(res.ok).toBe(true);
    const doc = await prisma.document.findFirstOrThrow({ where: { projectId, title: "Plano directo" } });
    expect(doc.url).toBe(`/api/media/${key}`);
    expect(doc.fileType).toBe("PDF");
    expect(doc.sha256).toBe("f".repeat(64));
    expect(storagePut).not.toHaveBeenCalled();
    expect(storageGetRange).toHaveBeenCalledWith(key, 0, 31);
  });
  it("rejects a presigned upload whose stored magic bytes do not match its extension", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const badKey = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeee99.pdf";
    storageGetRange.mockResolvedValueOnce(Buffer.from("<html><script>alert(1)</script></html>"));
    const grant = issueUploadGrant(adminId, projectId, badKey, "PDF");
    const res = await registerDocument(null, fdForRegister(grant));
    expect(res.ok).toBe(false);
    expect(storageRemove).toHaveBeenCalledWith(badKey);
  });
  it("records a presigned IMAGE within the pixel limits", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const imgKey = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeee21.png";
    storageGetRange.mockImplementation(async (k: string) => (k === imgKey ? makePngHeader(4000, 3000) : makeFixtureBuffer("application/pdf")));
    storageStat.mockResolvedValue({ size: 24 });
    const grant = issueUploadGrant(adminId, projectId, imgKey, "IMAGE");
    const fd = fdForRegister(grant);
    fd.set("title", "foto-directa");
    const res = await registerDocument(null, fd);
    expect(res.ok).toBe(true);
    expect(storageGetRange).toHaveBeenCalledWith(imgKey, 0, 23);
    expect(storageRemove).not.toHaveBeenCalled();
  });
  it("rejects and deletes a presigned IMAGE exceeding the pixel limits", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const imgKey = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeee22.png";
    storageStat.mockResolvedValue({ size: 200_000 });
    storageGetRange.mockResolvedValue(makePngHeader(10_000, 10_000));
    const grant = issueUploadGrant(adminId, projectId, imgKey, "IMAGE");
    const fd = fdForRegister(grant);
    fd.set("title", "bomba-directa");
    const res = await registerDocument(null, fd);
    expect(res.ok).toBe(false);
    expect(storageGetRange).toHaveBeenCalledWith(imgKey, 0, 64 * 1024 - 1);
    expect(storageRemove).toHaveBeenCalledWith(imgKey);
    expect(await prisma.document.findFirst({ where: { projectId, title: "bomba-directa" } })).toBeNull();
  });
  it("names the 40 MP limit when a presigned IMAGE is too large", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const imgKey = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeee23.png";
    storageStat.mockResolvedValue({ size: 200_000 });
    storageGetRange.mockResolvedValue(makePngHeader(10_000, 10_000));
    const grant = issueUploadGrant(adminId, projectId, imgKey, "IMAGE");
    const res = await registerDocument(null, fdForRegister(grant));
    expect(res.ok).toBe(false);
    expect(res.ok ? "" : res.error).toContain("40 MP");
    expect(res.ok ? "" : res.error).not.toContain("{max}");
  });
  it("ignores a thumbnail grant for the main file's own key, without deleting the file", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const imgKey = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeee24.png";
    storageGetRange.mockResolvedValue(makePngHeader(4000, 3000));
    storageStat.mockResolvedValue({ size: 3 * 1024 * 1024 });
    const grant = issueUploadGrant(adminId, projectId, imgKey, "IMAGE");
    const fd = fdForRegister(grant);
    fd.set("title", "misma-llave");
    fd.set("thumbKey", grant.key);
    fd.set("thumbFileType", grant.fileType);
    fd.set("thumbExp", String(grant.exp));
    fd.set("thumbToken", grant.token);
    const res = await registerDocument(null, fd);
    expect(res.ok).toBe(true);
    expect(storageRemove).not.toHaveBeenCalled();
    const doc = await prisma.document.findFirstOrThrow({ where: { projectId, title: "misma-llave" } });
    expect(doc.thumbKey).toBeNull();
  });
  it("rejects and deletes a presigned IMAGE whose dimensions cannot be parsed", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const imgKey = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeee23.jpg";
    // Valid JPEG magic bytes but no SOF marker anywhere in the readable head.
    const noSof = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x04, 0x00, 0x00]), Buffer.alloc(16)]);
    storageStat.mockResolvedValue({ size: noSof.length });
    storageGetRange.mockResolvedValue(noSof);
    const grant = issueUploadGrant(adminId, projectId, imgKey, "IMAGE");
    const fd = fdForRegister(grant);
    fd.set("title", "jpeg-sin-dimensiones");
    const res = await registerDocument(null, fd);
    expect(res.ok).toBe(false);
    expect(storageRemove).toHaveBeenCalledWith(imgKey);
  });
  it("refuses a replayed grant for a key that is already registered, without deleting it", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const dupKey = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeee24.pdf";
    const grant = issueUploadGrant(adminId, projectId, dupKey, "PDF");
    const first = fdForRegister(grant);
    first.set("title", "replay-original");
    expect((await registerDocument(null, first)).ok).toBe(true);
    const replay = fdForRegister(grant);
    replay.set("title", "replay-copia");
    const res = await registerDocument(null, replay);
    expect(res.ok).toBe(false);
    expect(await prisma.document.count({ where: { url: `/api/media/${dupKey}` } })).toBe(1);
    expect(storageRemove).not.toHaveBeenCalled();
  });
  it("rejects a grant minted for a different project", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const grant = issueUploadGrant(adminId, otherProjectId, key, "PDF");
    const res = await registerDocument(null, fdForRegister(grant));
    expect(res.ok).toBe(false);
  });
  it("records a valid IMAGE thumbnail grant without changing url or sha256", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const fileKey = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeee01.pdf";
    const thumbKey = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeee02.webp";
    const grant = issueUploadGrant(adminId, projectId, fileKey, "PDF");
    const thumb = issueUploadGrant(adminId, projectId, thumbKey, "IMAGE");
    const fd = fdForRegister(grant);
    fd.set("title", "Plano con miniatura");
    fd.set("fileName", "Planta Eléctrica.pdf");
    fd.set("thumbKey", thumb.key);
    fd.set("thumbFileType", thumb.fileType);
    fd.set("thumbExp", String(thumb.exp));
    fd.set("thumbToken", thumb.token);
    const res = await registerDocument(null, fd);
    expect(res.ok).toBe(true);
    const doc = await prisma.document.findFirstOrThrow({ where: { projectId, title: "Plano con miniatura" } });
    expect(doc.url).toBe(`/api/media/${fileKey}`);
    expect(doc.sha256).toBe("f".repeat(64));
    expect(doc.thumbKey).toBe(thumbKey);
    expect(doc.fileName).toBe("Planta Eléctrica.pdf");
  });
  it("drops a forged thumbnail token but still records the plano", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const fileKey = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeee03.pdf";
    const thumbKey = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeee04.webp";
    const grant = issueUploadGrant(adminId, projectId, fileKey, "PDF");
    const thumb = issueUploadGrant(adminId, projectId, thumbKey, "IMAGE");
    const fd = fdForRegister(grant);
    fd.set("title", "forged-thumb");
    fd.set("thumbKey", thumb.key);
    fd.set("thumbFileType", thumb.fileType);
    fd.set("thumbExp", String(thumb.exp));
    fd.set("thumbToken", "0".repeat(64));
    const res = await registerDocument(null, fd);
    expect(res.ok).toBe(true);
    const doc = await prisma.document.findFirstOrThrow({ where: { projectId, title: "forged-thumb" } });
    expect(doc.url).toBe(`/api/media/${fileKey}`);
    expect(doc.thumbKey).toBeNull();
  });
  it("drops another user's thumbnail grant but still records the plano", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const fileKey = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeee05.pdf";
    const thumbKey = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeee06.webp";
    const grant = issueUploadGrant(adminId, projectId, fileKey, "PDF");
    const thumb = issueUploadGrant(residentId, projectId, thumbKey, "IMAGE");
    const fd = fdForRegister(grant);
    fd.set("title", "foreign-thumb");
    fd.set("thumbKey", thumb.key);
    fd.set("thumbFileType", thumb.fileType);
    fd.set("thumbExp", String(thumb.exp));
    fd.set("thumbToken", thumb.token);
    const res = await registerDocument(null, fd);
    expect(res.ok).toBe(true);
    const doc = await prisma.document.findFirstOrThrow({ where: { projectId, title: "foreign-thumb" } });
    expect(doc.url).toBe(`/api/media/${fileKey}`);
    expect(doc.thumbKey).toBeNull();
  });
  it("drops a non-image thumbnail type but still records the plano", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const fileKey = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeee07.pdf";
    const thumbKey = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeee08.pdf";
    const grant = issueUploadGrant(adminId, projectId, fileKey, "PDF");
    const thumb = issueUploadGrant(adminId, projectId, thumbKey, "PDF");
    const fd = fdForRegister(grant);
    fd.set("title", "pdf-thumb");
    fd.set("thumbKey", thumb.key);
    fd.set("thumbFileType", thumb.fileType);
    fd.set("thumbExp", String(thumb.exp));
    fd.set("thumbToken", thumb.token);
    const res = await registerDocument(null, fd);
    expect(res.ok).toBe(true);
    const doc = await prisma.document.findFirstOrThrow({ where: { projectId, title: "pdf-thumb" } });
    expect(doc.url).toBe(`/api/media/${fileKey}`);
    expect(doc.thumbKey).toBeNull();
  });
  it("deletes and drops a presigned thumbnail exceeding the 2 MB size cap", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const fileKey = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeee11.pdf";
    const thumbKey = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeee12.png";
    storageStat.mockImplementation(async (k: string) => (k === thumbKey ? { size: 2 * 1024 * 1024 + 1 } : { size: 100 }));
    const grant = issueUploadGrant(adminId, projectId, fileKey, "PDF");
    const thumb = issueUploadGrant(adminId, projectId, thumbKey, "IMAGE");
    const fd = fdForRegister(grant);
    fd.set("title", "oversized-thumb");
    fd.set("thumbKey", thumb.key); fd.set("thumbFileType", thumb.fileType);
    fd.set("thumbExp", String(thumb.exp)); fd.set("thumbToken", thumb.token);
    const res = await registerDocument(null, fd);
    expect(res.ok).toBe(true);
    const doc = await prisma.document.findFirstOrThrow({ where: { projectId, title: "oversized-thumb" } });
    expect(doc.thumbKey).toBeNull();
    expect(storageRemove).toHaveBeenCalledWith(thumbKey);
  });
  it("deletes and drops a presigned thumbnail exceeding pixel dimension limits", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const fileKey = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeee13.pdf";
    const thumbKey = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeee14.png";
    storageGetRange.mockImplementation(async (k: string) => (
      k === thumbKey ? makePngHeader(25_000, 100) : makeFixtureBuffer("application/pdf")
    ));
    const grant = issueUploadGrant(adminId, projectId, fileKey, "PDF");
    const thumb = issueUploadGrant(adminId, projectId, thumbKey, "IMAGE");
    const fd = fdForRegister(grant);
    fd.set("title", "bomb-thumb");
    fd.set("thumbKey", thumb.key); fd.set("thumbFileType", thumb.fileType);
    fd.set("thumbExp", String(thumb.exp)); fd.set("thumbToken", thumb.token);
    const res = await registerDocument(null, fd);
    expect(res.ok).toBe(true);
    const doc = await prisma.document.findFirstOrThrow({ where: { projectId, title: "bomb-thumb" } });
    expect(doc.thumbKey).toBeNull();
    expect(storageRemove).toHaveBeenCalledWith(thumbKey);
  });
  it("rejects a grant issued to a different user", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const grant = issueUploadGrant(residentId, projectId, key, "PDF");
    const res = await registerDocument(null, fdForRegister(grant));
    expect(res.ok).toBe(false);
  });
  it("rejects a tampered key even with an otherwise valid grant", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const grant = issueUploadGrant(adminId, projectId, key, "PDF");
    const res = await registerDocument(null, fdForRegister({ ...grant, key: "11111111-2222-3333-4444-555555555555.pdf" }));
    expect(res.ok).toBe(false);
  });
  it("rejects a key that is not a generated object name", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const grant = issueUploadGrant(adminId, projectId, "../../etc/passwd", "PDF");
    const res = await registerDocument(null, fdForRegister(grant));
    expect(res.ok).toBe(false);
  });
  it("rejects an unassigned resident even with a valid grant", async () => {
    await prisma.projectAssignment.deleteMany({ where: { projectId, userId: residentId } });
    authMock.mockResolvedValue({ user: { id: residentId, companyId, role: "RESIDENT" } });
    const grant = issueUploadGrant(residentId, projectId, key, "PDF");
    const res = await registerDocument(null, fdForRegister(grant));
    expect(res.ok).toBe(false);
  });
});

describe("setDocumentThumbnail", () => {
  async function seedDoc(thumbKey: string | null = null) {
    return prisma.document.create({
      data: {
        projectId, kind: "PLANO", title: `thumb-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        url: `/api/media/${crypto.randomUUID()}.pdf`, sha256: "b".repeat(64), fileType: "PDF",
        uploadedById: adminId, thumbKey,
      },
    });
  }
  it("sets thumbKey only where it is null", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const doc = await seedDoc(null);
    const first = issueUploadGrant(adminId, projectId, "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeef01.webp", "IMAGE");
    const fd = new FormData();
    fd.set("documentId", doc.id);
    fd.set("thumbKey", first.key); fd.set("thumbFileType", first.fileType);
    fd.set("thumbExp", String(first.exp)); fd.set("thumbToken", first.token);
    expect((await setDocumentThumbnail(null, fd)).ok).toBe(true);
    expect((await prisma.document.findUniqueOrThrow({ where: { id: doc.id } })).thumbKey).toBe(first.key);

    const second = issueUploadGrant(adminId, projectId, "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeef02.webp", "IMAGE");
    const fd2 = new FormData();
    fd2.set("documentId", doc.id);
    fd2.set("thumbKey", second.key); fd2.set("thumbFileType", second.fileType);
    fd2.set("thumbExp", String(second.exp)); fd2.set("thumbToken", second.token);
    expect((await setDocumentThumbnail(null, fd2)).ok).toBe(true);
    expect((await prisma.document.findUniqueOrThrow({ where: { id: doc.id } })).thumbKey).toBe(first.key);
    expect(storageRemove).toHaveBeenCalledWith(second.key);
  });
  it("rejects and deletes an oversized presigned thumbnail", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const doc = await seedDoc(null);
    const key = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeef05.png";
    storageStat.mockResolvedValueOnce({ size: 2 * 1024 * 1024 + 1 });
    const grant = issueUploadGrant(adminId, projectId, key, "IMAGE");
    const fd = new FormData();
    fd.set("documentId", doc.id);
    fd.set("thumbKey", grant.key); fd.set("thumbFileType", grant.fileType);
    fd.set("thumbExp", String(grant.exp)); fd.set("thumbToken", grant.token);
    const res = await setDocumentThumbnail(null, fd);
    expect(res.ok).toBe(false);
    expect(storageRemove).toHaveBeenCalledWith(key);
    expect((await prisma.document.findUniqueOrThrow({ where: { id: doc.id } })).thumbKey).toBeNull();
  });
  it("rejects and deletes a presigned thumbnail with excessive pixel dimensions", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const doc = await seedDoc(null);
    const key = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeef06.png";
    storageGetRange.mockResolvedValueOnce(makePngHeader(10_000, 10_000));
    const grant = issueUploadGrant(adminId, projectId, key, "IMAGE");
    const fd = new FormData();
    fd.set("documentId", doc.id);
    fd.set("thumbKey", grant.key); fd.set("thumbFileType", grant.fileType);
    fd.set("thumbExp", String(grant.exp)); fd.set("thumbToken", grant.token);
    const res = await setDocumentThumbnail(null, fd);
    expect(res.ok).toBe(false);
    expect(storageRemove).toHaveBeenCalledWith(key);
    expect((await prisma.document.findUniqueOrThrow({ where: { id: doc.id } })).thumbKey).toBeNull();
  });
  it("refuses a thumbnail key already registered to another document, without deleting it", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const key = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeef07.webp";
    await seedDoc(key);
    const target = await seedDoc(null);
    const grant = issueUploadGrant(adminId, projectId, key, "IMAGE");
    const fd = new FormData();
    fd.set("documentId", target.id);
    fd.set("thumbKey", grant.key); fd.set("thumbFileType", grant.fileType);
    fd.set("thumbExp", String(grant.exp)); fd.set("thumbToken", grant.token);
    const res = await setDocumentThumbnail(null, fd);
    expect(res.ok).toBe(false);
    expect(storageRemove).not.toHaveBeenCalled();
    expect((await prisma.document.findUniqueOrThrow({ where: { id: target.id } })).thumbKey).toBeNull();
  });
  it("rejects another tenant", async () => {
    authMock.mockResolvedValue({ user: { id: otherAdminId, companyId: otherCompanyId, role: "ADMIN" } });
    const doc = await seedDoc(null);
    const grant = issueUploadGrant(otherAdminId, projectId, "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeef03.webp", "IMAGE");
    const fd = new FormData();
    fd.set("documentId", doc.id);
    fd.set("thumbKey", grant.key); fd.set("thumbFileType", grant.fileType);
    fd.set("thumbExp", String(grant.exp)); fd.set("thumbToken", grant.token);
    const res = await setDocumentThumbnail(null, fd);
    expect(res.ok).toBe(false);
    expect((await prisma.document.findUniqueOrThrow({ where: { id: doc.id } })).thumbKey).toBeNull();
  });
  it("rejects an unassigned resident", async () => {
    await prisma.projectAssignment.deleteMany({ where: { projectId, userId: residentId } });
    authMock.mockResolvedValue({ user: { id: residentId, companyId, role: "RESIDENT" } });
    const doc = await seedDoc(null);
    const grant = issueUploadGrant(residentId, projectId, "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeef04.webp", "IMAGE");
    const fd = new FormData();
    fd.set("documentId", doc.id);
    fd.set("thumbKey", grant.key); fd.set("thumbFileType", grant.fileType);
    fd.set("thumbExp", String(grant.exp)); fd.set("thumbToken", grant.token);
    const res = await setDocumentThumbnail(null, fd);
    expect(res.ok).toBe(false);
  });
});
