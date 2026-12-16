import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { generateRegistrationCode } from "@/lib/project/registration-code";
import { storage } from "@/lib/storage";
import { UserError } from "@/lib/errors/user-error";
import { inspectPdfSibling, inspectViewPhoto } from "@/lib/supervision/images";
import { issueSupervisionGrant } from "@/lib/supervision/grant";
import { confirmSupervisionPhotos } from "@/lib/supervision/confirm";
import { syncSupervision, type SyncObservationInput } from "@/lib/supervision/sync";
import { replyToSupervision } from "@/lib/supervision/reply";
import { markSupervisionRead } from "@/lib/supervision/read";
import { listSupervisions, loadSealInput } from "@/lib/supervision/query";
import { sweepExpiredStaging } from "@/lib/supervision/cleanup";
import { supervisionSeal, verifyReplyChain, verifySupervisionSeal, type SealInput } from "@/lib/supervision/seal";
import { GENESIS_HASH, MAX_DESCRIPTION, MAX_REPLY, PDF_MAX_BYTES } from "@/lib/supervision/limits";
import { INCLUDE_COMPANY_SEAL, buildSupervisionPdf } from "@/lib/supervision/pdf";
import { putPhoto } from "@/lib/supervision/upload-client";
import { PUT as putUpload } from "@/app/api/supervisiones/uploads/put/route";
import type { Role } from "@prisma/client";
import type { SessionUser } from "@/lib/authz/projects";
import type { Storage } from "@/lib/storage/types";

const authMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { GET as getPdf } from "@/app/api/supervisiones/[id]/pdf/route";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function jpeg(width: number, height: number, extra = 0): Buffer {
  const body = Buffer.alloc(4);
  body.writeUInt16BE(height, 0);
  body.writeUInt16BE(width, 2);
  const core = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08]),
    body,
    Buffer.from([0x01, 0x01, 0x11, 0x00, 0xff, 0xd9]),
  ]);
  if (extra <= 0) return core;
  return Buffer.concat([core, Buffer.alloc(extra, 0)]);
}

let companyId = "";
let otherCompanyId = "";
let projectId = "";
let archivedId = "";
let segmentId = "";
const ids: Record<string, string> = {};
let signatureKey = "";

const actor = (id: string, company: string, role: Role): SessionUser => ({ id, companyId: company, role });

async function user(role: Role, company: string, name: string, email: string) {
  const row = await prisma.user.create({
    data: { email, name, role, companyId: company, passwordHash: "x", signatureKey },
  });
  return row.id;
}

beforeAll(async () => {
  const s = `sup-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const saved = await storage.put({ buffer: PNG, filename: "firma.png", contentType: "image/png" });
  signatureKey = saved.key;
  companyId = (await prisma.company.create({ data: { name: `Sup Co ${s}` } })).id;
  otherCompanyId = (await prisma.company.create({ data: { name: `Sup Other ${s}` } })).id;
  ids.admin = await user("ADMIN", companyId, "Ada Admin", `sup-a-${s}@x.do`);
  ids.manager = await user("MANAGER", companyId, "Mario Manager", `sup-m-${s}@x.do`);
  ids.supervisor = await user("SUPERVISOR", companyId, "Sara Supervisor", `sup-s-${s}@x.do`);
  ids.resident = await user("RESIDENT", companyId, "Rita Resident", `sup-r-${s}@x.do`);
  ids.superadmin = await user("SUPERADMIN", companyId, "Super", `sup-sa-${s}@x.do`);
  ids.outsider = await user("ADMIN", otherCompanyId, "Otto", `sup-o-${s}@x.do`);
  projectId = (await prisma.project.create({ data: { companyId, name: `Obra ${s}`, registrationCode: generateRegistrationCode() } })).id;
  archivedId = (await prisma.project.create({
    data: { companyId, name: `Archived ${s}`, registrationCode: generateRegistrationCode(), archivedAt: new Date() },
  })).id;
  segmentId = (await prisma.segment.create({ data: { projectId, name: "Sala" } })).id;
  await prisma.projectAssignment.createMany({
    data: [
      { projectId, userId: ids.supervisor, role: "SUPERVISOR" },
      { projectId, userId: ids.resident, role: "RESIDENT" },
      { projectId, userId: ids.superadmin, role: "SUPERVISOR" },
      { projectId: archivedId, userId: ids.supervisor, role: "SUPERVISOR" },
    ],
  });
});

afterAll(async () => {
  await prisma.notification.deleteMany({ where: { companyId: { in: [companyId, otherCompanyId] } } });
  await prisma.supervisionPhotoStaging.deleteMany({ where: { projectId: { in: [projectId, archivedId] } } });
  await prisma.supervision.deleteMany({ where: { projectId: { in: [projectId, archivedId] } } });
  await prisma.projectAssignment.deleteMany({ where: { projectId: { in: [projectId, archivedId] } } });
  await prisma.segment.deleteMany({ where: { projectId: { in: [projectId, archivedId] } } });
  await prisma.project.deleteMany({ where: { id: { in: [projectId, archivedId] } } });
  await prisma.user.deleteMany({ where: { companyId: { in: [companyId, otherCompanyId] } } });
  await prisma.company.deleteMany({ where: { id: { in: [companyId, otherCompanyId] } } });
  await prisma.$disconnect();
});

async function stageVerified(ownerId: string, idempotencyKey: string, count: number, project = projectId) {
  const view = jpeg(20, 10);
  const pdf = jpeg(20, 10);
  const facts = inspectViewPhoto(view);
  const pdfFacts = inspectPdfSibling(pdf, facts);
  const rows = [];
  for (let i = 0; i < count; i++) {
    const viewSaved = await storage.put({ buffer: view, filename: "v.jpg", contentType: "image/jpeg" });
    const pdfSaved = await storage.put({ buffer: pdf, filename: "p.jpg", contentType: "image/jpeg" });
    rows.push({
      projectId: project,
      userId: ownerId,
      idempotencyKey,
      clientPhotoId: `ph-${i}`,
      key: viewSaved.key,
      pdfKey: pdfSaved.key,
      sha256: facts.sha256,
      pdfSha256: pdfFacts.sha256,
      bytes: facts.bytes,
      width: facts.width,
      height: facts.height,
      verifiedAt: new Date(),
      expiresAt: new Date(Date.now() + 86_400_000),
    });
  }
  await prisma.supervisionPhotoStaging.createMany({ data: rows });
  return rows;
}

function observationsFor(count: number, photosEach: number, description = "Fisura"): SyncObservationInput[] {
  const observations: SyncObservationInput[] = [];
  let cursor = 0;
  for (let i = 0; i < count; i++) {
    const photos = [];
    for (let p = 0; p < photosEach; p++) {
      photos.push({ clientPhotoId: `ph-${cursor}` });
      cursor += 1;
    }
    observations.push({ segmentId: null, priority: i === 0 ? "CRITICAL" : "LOW", description, photos });
  }
  return observations;
}

describe("supervision seal", () => {
  it("breaks when any single field changes", () => {
    const input: SealInput = {
      projectId: "p",
      authorId: "a",
      authorName: "Ada",
      authorRole: "SUPERVISOR",
      startedAt: "2026-12-14T12:00:00.000Z",
      clientCapturedAt: "2026-12-14T13:00:00.000Z",
      serverCreatedAt: "2026-12-14T13:00:01.000Z",
      signatureSha256: "ab".repeat(32),
      observations: [{
        segmentName: "Sala",
        priority: "CRITICAL",
        description: "Fisura",
        photos: [{ sha256: "11".repeat(32), pdfSha256: "22".repeat(32) }],
      }],
    };
    const seal = supervisionSeal(input);
    expect(verifySupervisionSeal(input, seal)).toBe(true);
    const tweaks: SealInput[] = [
      { ...input, projectId: "other" },
      { ...input, authorId: "other" },
      { ...input, authorName: "Other" },
      { ...input, authorRole: "ADMIN" },
      { ...input, startedAt: "2026-12-15T12:00:00.000Z" },
      { ...input, clientCapturedAt: "2026-12-14T13:00:02.000Z" },
      { ...input, serverCreatedAt: "2026-12-14T13:00:03.000Z" },
      { ...input, signatureSha256: "cd".repeat(32) },
      { ...input, observations: [{ ...input.observations[0], segmentName: "Cocina" }] },
      { ...input, observations: [{ ...input.observations[0], priority: "LOW" }] },
      { ...input, observations: [{ ...input.observations[0], description: "Otra" }] },
      { ...input, observations: [{ ...input.observations[0], photos: [{ sha256: "33".repeat(32), pdfSha256: "22".repeat(32) }] }] },
      { ...input, observations: [{ ...input.observations[0], photos: [{ sha256: "11".repeat(32), pdfSha256: "44".repeat(32) }] }] },
    ];
    for (const tweak of tweaks) expect(verifySupervisionSeal(tweak, seal)).toBe(false);
  });

  it("rejects a PDF sibling with a different aspect", () => {
    const view = inspectViewPhoto(jpeg(40, 10));
    expect(() => inspectPdfSibling(jpeg(20, 20), view)).toThrow(UserError);
    expect(inspectPdfSibling(jpeg(8, 2), view).width).toBe(8);
  });

  it("rejects a PDF sibling over 16 KB and accepts one at the cap", () => {
    const view = inspectViewPhoto(jpeg(40, 10));
    const core = jpeg(8, 2);
    const atCap = jpeg(8, 2, PDF_MAX_BYTES - core.length);
    expect(atCap.length).toBe(PDF_MAX_BYTES);
    expect(inspectPdfSibling(atCap, view).bytes).toBe(PDF_MAX_BYTES);
    expect(() => inspectPdfSibling(jpeg(8, 2, PDF_MAX_BYTES - core.length + 1), view)).toThrow(UserError);
  });

  it("keeps a 300-photo report under 5.5 MB at the 16 KB cap", async () => {
    const sibling = jpeg(8, 8, PDF_MAX_BYTES - jpeg(8, 8).length);
    expect(sibling.length).toBe(PDF_MAX_BYTES);
    const description = "m".repeat(MAX_DESCRIPTION);
    const observations = Array.from({ length: 200 }, (_, index) => ({
      number: index + 1,
      bloque: "Sin bloque",
      priority: "Crítica",
      description,
      photos: Array.from({ length: index < 100 ? 2 : 1 }, () => sibling),
    }));
    expect(observations.reduce((sum, observation) => sum + observation.photos.length, 0)).toBe(300);
    const built = await buildSupervisionPdf({
      projectName: "Obra",
      title: "Supervisión",
      authorLine: "Ada",
      summaryHeading: "Resumen",
      repliesHeading: "Respuestas",
      signatureHeading: "Firma",
      noReplies: "Ninguna",
      missingPhoto: "Sin foto",
      missingSignature: "Sin firma",
      columns: { bloque: "Bloque", low: "Leve", medium: "Media", critical: "Crítica" },
      summary: [{ bloque: "Sin bloque", low: 0, medium: 0, critical: 200 }],
      observations,
      replies: [],
      signaturePng: PNG,
    });
    expect(built.length).toBeLessThan(Math.floor(5.5 * 1024 * 1024));
  });
});

describe("supervision sync", () => {
  it("lets each create role through, refuses a resident, and follows registro access on an archived obra", async () => {
    const key = randomUUID();
    await stageVerified(ids.supervisor, key, 1);
    const created = await syncSupervision(actor(ids.supervisor, companyId, "SUPERVISOR"), {
      projectId,
      idempotencyKey: key,
      startedAt: new Date().toISOString(),
      clientCapturedAt: new Date().toISOString(),
      observations: observationsFor(1, 1),
    });
    expect(created.ok && created.created).toBe(true);

    for (const role of ["ADMIN", "MANAGER", "SUPERADMIN"] as const) {
      const idem = randomUUID();
      await stageVerified(ids[role.toLowerCase()], idem, 1);
      const result = await syncSupervision(actor(ids[role.toLowerCase()], companyId, role), {
        projectId,
        idempotencyKey: idem,
        startedAt: new Date().toISOString(),
        clientCapturedAt: new Date().toISOString(),
        observations: observationsFor(1, 1),
      });
      expect(result.ok).toBe(true);
    }

    const residentKey = randomUUID();
    await expect(syncSupervision(actor(ids.resident, companyId, "RESIDENT"), {
      projectId,
      idempotencyKey: residentKey,
      startedAt: new Date().toISOString(),
      clientCapturedAt: new Date().toISOString(),
      observations: observationsFor(1, 1),
    })).rejects.toMatchObject({ key: "unauthorized" });

    await expect(syncSupervision(actor(ids.outsider, otherCompanyId, "ADMIN"), {
      projectId,
      idempotencyKey: randomUUID(),
      startedAt: new Date().toISOString(),
      clientCapturedAt: new Date().toISOString(),
      observations: observationsFor(1, 1),
    })).rejects.toMatchObject({ key: "unauthorized" });

    const archivedKey = randomUUID();
    await stageVerified(ids.admin, archivedKey, 1, archivedId);
    const onArchived = await syncSupervision(actor(ids.admin, companyId, "ADMIN"), {
      projectId: archivedId,
      idempotencyKey: archivedKey,
      startedAt: new Date().toISOString(),
      clientCapturedAt: new Date().toISOString(),
      observations: observationsFor(1, 1),
    });
    expect(onArchived.ok).toBe(true);
    await expect(syncSupervision(actor(ids.supervisor, companyId, "SUPERVISOR"), {
      projectId: archivedId,
      idempotencyKey: randomUUID(),
      startedAt: new Date().toISOString(),
      clientCapturedAt: new Date().toISOString(),
      observations: observationsFor(1, 1),
    })).rejects.toMatchObject({ key: "unauthorized" });
  });

  it("seals once, keeps the bloque name, and the same key does not create a second row", async () => {
    const key = randomUUID();
    await stageVerified(ids.supervisor, key, 1);
    const first = await syncSupervision(actor(ids.supervisor, companyId, "SUPERVISOR"), {
      projectId,
      idempotencyKey: key,
      startedAt: "2026-12-01T15:00:00.000Z",
      clientCapturedAt: "2026-12-01T16:00:00.000Z",
      observations: [{ segmentId, priority: "CRITICAL", description: "Grieta", photos: [{ clientPhotoId: "ph-0" }] }],
    });
    expect(first.ok && first.created).toBe(true);
    const second = await syncSupervision(actor(ids.supervisor, companyId, "SUPERVISOR"), {
      projectId,
      idempotencyKey: key,
      startedAt: "2026-12-01T15:00:00.000Z",
      clientCapturedAt: "2026-12-01T16:00:00.000Z",
      observations: [{ segmentId, priority: "CRITICAL", description: "Grieta", photos: [{ clientPhotoId: "ph-0" }] }],
    });
    expect(second.ok && !second.created).toBe(true);
    expect(await prisma.supervision.count({ where: { projectId, idempotencyKey: key } })).toBe(1);

    const loaded = await loadSealInput(first.ok ? first.id : "");
    expect(loaded && verifySupervisionSeal(loaded.input, loaded.seal)).toBe(true);
    await prisma.segment.update({ where: { id: segmentId }, data: { name: "Sala renombrada" } });
    const observation = await prisma.supervisionObservation.findFirst({ where: { supervisionId: first.ok ? first.id : "" } });
    expect(observation?.segmentName).toBe("Sala");
    const after = await loadSealInput(first.ok ? first.id : "");
    expect(after && verifySupervisionSeal(after.input, after.seal)).toBe(true);
    await prisma.supervisionObservation.update({ where: { id: observation!.id }, data: { description: "Cambiada" } });
    const tampered = await loadSealInput(first.ok ? first.id : "");
    expect(tampered && verifySupervisionSeal(tampered.input, tampered.seal)).toBe(false);
    await prisma.segment.update({ where: { id: segmentId }, data: { name: "Sala" } });
  });

  it("refuses a missing signature and deletes the signature copy when the transaction fails", async () => {
    const missingKey = randomUUID();
    await stageVerified(ids.manager, missingKey, 1);
    await prisma.user.update({ where: { id: ids.manager }, data: { signatureKey: null } });
    await expect(syncSupervision(actor(ids.manager, companyId, "MANAGER"), {
      projectId,
      idempotencyKey: missingKey,
      startedAt: new Date().toISOString(),
      clientCapturedAt: new Date().toISOString(),
      observations: observationsFor(1, 1),
    })).rejects.toMatchObject({ key: "supervisionSignatureMissing" });
    expect(await prisma.supervision.count({ where: { idempotencyKey: missingKey } })).toBe(0);
    expect(await prisma.supervisionPhotoStaging.count({ where: { idempotencyKey: missingKey } })).toBe(1);
    await prisma.user.update({ where: { id: ids.manager }, data: { signatureKey } });

    const key = randomUUID();
    await stageVerified(ids.admin, key, 1);
    const puts: string[] = [];
    const put = vi.spyOn(storage, "put").mockImplementation(async (file) => {
      const saved = await storage.put(file);
      return saved;
    });
    // The spy above would recurse. Restore and wrap the original.
    put.mockRestore();
    const originalPut = storage.put.bind(storage);
    const originalRemove = storage.remove!.bind(storage);
    const removed: string[] = [];
    vi.spyOn(storage, "put").mockImplementation(async (file) => {
      const saved = await originalPut(file);
      puts.push(saved.key);
      return saved;
    });
    vi.spyOn(storage, "remove").mockImplementation(async (objectKey) => {
      removed.push(objectKey);
      await originalRemove(objectKey);
    });
    vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(new Error("forced failure"));
    await expect(syncSupervision(actor(ids.admin, companyId, "ADMIN"), {
      projectId,
      idempotencyKey: key,
      startedAt: new Date().toISOString(),
      clientCapturedAt: new Date().toISOString(),
      observations: observationsFor(1, 1),
    })).rejects.toThrow("forced failure");
    expect(puts.length).toBe(3);
    for (const putKey of puts) {
      expect(removed).toContain(putKey);
      expect(await storage.stat?.(putKey)).toBeNull();
    }
    expect(await prisma.supervision.count({ where: { idempotencyKey: key } })).toBe(0);
    vi.restoreAllMocks();
  });

  it("stops when a photo is unverified and finishes on the next call", async () => {
    const key = randomUUID();
    await stageVerified(ids.supervisor, key, 1);
    await prisma.supervisionPhotoStaging.updateMany({ where: { idempotencyKey: key }, data: { verifiedAt: null } });
    const paused = await syncSupervision(actor(ids.supervisor, companyId, "SUPERVISOR"), {
      projectId,
      idempotencyKey: key,
      startedAt: new Date().toISOString(),
      clientCapturedAt: new Date().toISOString(),
      observations: observationsFor(1, 1),
    });
    expect(paused.ok).toBe(false);
    if (!paused.ok) expect(paused.missing).toEqual(["ph-0"]);
    expect(await prisma.supervision.count({ where: { idempotencyKey: key } })).toBe(0);
    await prisma.supervisionPhotoStaging.updateMany({ where: { idempotencyKey: key }, data: { verifiedAt: new Date() } });
    const resumed = await syncSupervision(actor(ids.supervisor, companyId, "SUPERVISOR"), {
      projectId,
      idempotencyKey: key,
      startedAt: new Date().toISOString(),
      clientCapturedAt: new Date().toISOString(),
      observations: observationsFor(1, 1),
    });
    expect(resumed.ok && resumed.created).toBe(true);
  });

  it("enforces every cap at the limit and one past it", async () => {
    await expect(syncSupervision(actor(ids.admin, companyId, "ADMIN"), {
      projectId,
      idempotencyKey: randomUUID(),
      startedAt: new Date().toISOString(),
      clientCapturedAt: new Date().toISOString(),
      observations: observationsFor(201, 1),
    })).rejects.toMatchObject({ key: "supervisionTooManyObservations" });

    await expect(syncSupervision(actor(ids.admin, companyId, "ADMIN"), {
      projectId,
      idempotencyKey: randomUUID(),
      startedAt: new Date().toISOString(),
      clientCapturedAt: new Date().toISOString(),
      observations: [{ segmentId: null, priority: "LOW", description: "x", photos: Array.from({ length: 11 }, (_, i) => ({ clientPhotoId: `x${i}` })) }],
    })).rejects.toMatchObject({ key: "supervisionTooManyPhotos" });

    await expect(syncSupervision(actor(ids.admin, companyId, "ADMIN"), {
      projectId,
      idempotencyKey: randomUUID(),
      startedAt: new Date().toISOString(),
      clientCapturedAt: new Date().toISOString(),
      observations: Array.from({ length: 31 }, (_, n) => ({
        segmentId: null,
        priority: "LOW" as const,
        description: "x",
        photos: Array.from({ length: 10 }, (_, i) => ({ clientPhotoId: `t${n}-${i}` })),
      })),
    })).rejects.toMatchObject({ key: "supervisionPhotoTotal" });

    const tenKey = randomUUID();
    await stageVerified(ids.admin, tenKey, 10);
    const ten = await syncSupervision(actor(ids.admin, companyId, "ADMIN"), {
      projectId,
      idempotencyKey: tenKey,
      startedAt: new Date().toISOString(),
      clientCapturedAt: new Date().toISOString(),
      observations: observationsFor(1, 10),
    });
    expect(ten.ok).toBe(true);

    const longOk = randomUUID();
    await stageVerified(ids.admin, longOk, 1);
    const okText = await syncSupervision(actor(ids.admin, companyId, "ADMIN"), {
      projectId,
      idempotencyKey: longOk,
      startedAt: new Date().toISOString(),
      clientCapturedAt: new Date().toISOString(),
      observations: [{ segmentId: null, priority: "LOW", description: "a".repeat(MAX_DESCRIPTION), photos: [{ clientPhotoId: "ph-0" }] }],
    });
    expect(okText.ok).toBe(true);
    await expect(syncSupervision(actor(ids.admin, companyId, "ADMIN"), {
      projectId,
      idempotencyKey: randomUUID(),
      startedAt: new Date().toISOString(),
      clientCapturedAt: new Date().toISOString(),
      observations: [{ segmentId: null, priority: "LOW", description: "a".repeat(MAX_DESCRIPTION + 1), photos: [{ clientPhotoId: "ph-0" }] }],
    })).rejects.toMatchObject({ key: "supervisionTextTooLong" });
  });
});

describe("supervision uploads", () => {
  it("confirms 20 photos on the local driver and reports the time", async () => {
    const key = randomUUID();
    const view = jpeg(16, 16);
    const pdf = jpeg(16, 16);
    const photos = Array.from({ length: 20 }, (_, i) => ({ clientPhotoId: `c${i}`, size: view.length, pdfSize: pdf.length }));
    const granted = await issueSupervisionGrant(actor(ids.supervisor, companyId, "SUPERVISOR"), {
      projectId,
      idempotencyKey: key,
      photos,
    });
    expect(granted.photos[0].view.url.startsWith("/api/supervisiones/uploads/put")).toBe(true);
    for (const photo of granted.photos) {
      expect((await putUpload(new Request(`http://localhost${photo.view.url}`, { method: "PUT", body: new Uint8Array(view) }))).status).toBe(204);
      expect((await putUpload(new Request(`http://localhost${photo.pdf.url}`, { method: "PUT", body: new Uint8Array(pdf) }))).status).toBe(204);
    }
    const started = Date.now();
    const confirmed = await confirmSupervisionPhotos(actor(ids.supervisor, companyId, "SUPERVISOR"), {
      projectId,
      idempotencyKey: key,
      clientPhotoIds: photos.map((photo) => photo.clientPhotoId),
    });
    const confirmMs = Date.now() - started;
    expect(confirmed.ok).toBe(true);
    const verified = await prisma.supervisionPhotoStaging.count({ where: { idempotencyKey: key, verifiedAt: { not: null } } });
    expect(verified).toBe(20);

    const mismatchKey = randomUUID();
    const wide = jpeg(40, 10);
    const square = jpeg(20, 20);
    const bad = await issueSupervisionGrant(actor(ids.supervisor, companyId, "SUPERVISOR"), {
      projectId,
      idempotencyKey: mismatchKey,
      photos: [{ clientPhotoId: "bad", size: wide.length, pdfSize: square.length }],
    });
    await putUpload(new Request(`http://localhost${bad.photos[0].view.url}`, { method: "PUT", body: new Uint8Array(wide) }));
    await putUpload(new Request(`http://localhost${bad.photos[0].pdf.url}`, { method: "PUT", body: new Uint8Array(square) }));
    const rejected = await confirmSupervisionPhotos(actor(ids.supervisor, companyId, "SUPERVISOR"), {
      projectId,
      idempotencyKey: mismatchKey,
      clientPhotoIds: ["bad"],
    });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.error.key).toBe("supervisionPdfSibling");

    await mkdir("e2e/artifacts", { recursive: true });
    await writeFile("e2e/artifacts/q12-timing.json", JSON.stringify({ confirmMs }));
    expect(confirmMs).toBeLessThan(15_000);
  });

  it("keeps a verified photo verified when the phone asks again, and refuses a new PUT", async () => {
    const key = randomUUID();
    const view = jpeg(16, 16);
    const pdf = jpeg(16, 16);
    const supervisor = actor(ids.supervisor, companyId, "SUPERVISOR");
    const photos = [{ clientPhotoId: "again", size: view.length, pdfSize: pdf.length }];
    const first = await issueSupervisionGrant(supervisor, { projectId, idempotencyKey: key, photos });
    const oldPut = first.photos[0].view.url;
    expect((await putUpload(new Request(`http://localhost${oldPut}`, { method: "PUT", body: new Uint8Array(view) }))).status).toBe(204);
    expect((await putUpload(new Request(`http://localhost${first.photos[0].pdf.url}`, { method: "PUT", body: new Uint8Array(pdf) }))).status).toBe(204);
    expect((await confirmSupervisionPhotos(supervisor, { projectId, idempotencyKey: key, clientPhotoIds: ["again"] })).ok).toBe(true);
    const sealedHash = (await prisma.supervisionPhotoStaging.findFirstOrThrow({ where: { idempotencyKey: key } })).sha256;

    // The confirm response was lost: the phone asks for grants again.
    const second = await issueSupervisionGrant(supervisor, { projectId, idempotencyKey: key, photos });
    expect(second.photos[0]).toMatchObject({ clientPhotoId: "again", verified: true });
    expect(second.photos[0].view.url).toBe("");
    expect(second.photos[0].pdf.url).toBe("");

    // The first grant's PUT URL can no longer replace the verified bytes.
    expect((await putUpload(new Request(`http://localhost${oldPut}`, { method: "PUT", body: new Uint8Array(view) }))).status).toBe(409);
    expect((await confirmSupervisionPhotos(supervisor, { projectId, idempotencyKey: key, clientPhotoIds: ["again"] })).ok).toBe(true);
    expect((await prisma.supervisionPhotoStaging.findFirstOrThrow({ where: { idempotencyKey: key } })).sha256).toBe(sealedHash);
  });

  it("returns a presigned URL per photo when the driver can presign", async () => {
    const disk = {
      presignPut: async () => ({ url: "https://r2.example/new", key: `${randomUUID()}.jpg` }),
      presignPutAt: async (key: string) => ({ url: `https://r2.example/${key}`, key }),
      async put(file: { buffer: Buffer; filename: string; contentType: string }) {
        return storage.put(file);
      },
      async get(key: string) {
        return storage.get(key);
      },
    } as Storage;
    const granted = await issueSupervisionGrant(actor(ids.admin, companyId, "ADMIN"), {
      projectId,
      idempotencyKey: randomUUID(),
      photos: [{ clientPhotoId: "r2", size: 100, pdfSize: 80 }],
    }, disk);
    expect(granted.photos[0].view.url).toBe("https://r2.example/new");
    expect(granted.photos[0].pdf.url).toBe("https://r2.example/new");
    const fetchFn = vi.fn(async () => new Response(null, { status: 204 }));
    await putPhoto(granted.photos[0].view.url, new Blob([new Uint8Array(jpeg(4, 4))]), fetchFn as unknown as typeof fetch);
    expect(fetchFn).toHaveBeenCalledWith(granted.photos[0].view.url, expect.objectContaining({ method: "PUT" }));
  });

  it("allows 3 open supervisions and 1000 staged photos, and refuses one more", async () => {
    const owner = ids.admin;
    await prisma.supervisionPhotoStaging.deleteMany({ where: { userId: owner } });
    for (let i = 0; i < 3; i++) {
      await issueSupervisionGrant(actor(owner, companyId, "ADMIN"), {
        projectId,
        idempotencyKey: randomUUID(),
        photos: [{ clientPhotoId: `open-${i}`, size: 10, pdfSize: 10 }],
      });
    }
    await expect(issueSupervisionGrant(actor(owner, companyId, "ADMIN"), {
      projectId,
      idempotencyKey: randomUUID(),
      photos: [{ clientPhotoId: "open-extra", size: 10, pdfSize: 10 }],
    })).rejects.toMatchObject({ key: "supervisionTooManyOpen" });

    await prisma.supervisionPhotoStaging.deleteMany({ where: { userId: owner, verifiedAt: null, sha256: null } });
    const bucket = randomUUID();
    await prisma.supervisionPhotoStaging.createMany({
      data: Array.from({ length: 999 }, (_, i) => ({
        projectId,
        userId: owner,
        idempotencyKey: bucket,
        clientPhotoId: `bulk-${i}`,
        key: `${randomUUID()}.jpg`,
        pdfKey: `${randomUUID()}.jpg`,
        expiresAt: new Date(Date.now() + 86_400_000),
      })),
    });
    const edge = await issueSupervisionGrant(actor(owner, companyId, "ADMIN"), {
      projectId,
      idempotencyKey: randomUUID(),
      photos: [{ clientPhotoId: "thousand", size: 10, pdfSize: 10 }],
    });
    expect(edge.photos).toHaveLength(1);
    await expect(issueSupervisionGrant(actor(owner, companyId, "ADMIN"), {
      projectId,
      idempotencyKey: randomUUID(),
      photos: [{ clientPhotoId: "thousand-one", size: 10, pdfSize: 10 }],
    })).rejects.toMatchObject({ key: "supervisionTooManyStaged" });
    const again = await issueSupervisionGrant(actor(owner, companyId, "ADMIN"), {
      projectId,
      idempotencyKey: bucket,
      photos: [{ clientPhotoId: "bulk-0", size: 10, pdfSize: 10 }],
    });
    expect(again.photos[0].clientPhotoId).toBe("bulk-0");
    await prisma.supervisionPhotoStaging.deleteMany({ where: { userId: owner, verifiedAt: null } });
  });

  it("deletes expired staged photos that never sealed", async () => {
    const row = await prisma.supervisionPhotoStaging.create({
      data: {
        projectId,
        userId: ids.admin,
        idempotencyKey: randomUUID(),
        clientPhotoId: "old",
        key: `${randomUUID()}.jpg`,
        pdfKey: `${randomUUID()}.jpg`,
        expiresAt: new Date(Date.now() - 1000),
      },
    });
    await storage.putAt?.(row.key, { buffer: jpeg(4, 4), contentType: "image/jpeg" });
    const removed = await sweepExpiredStaging();
    expect(removed).toBeGreaterThan(0);
    expect(await prisma.supervisionPhotoStaging.findUnique({ where: { id: row.id } })).toBeNull();
    expect(await storage.stat?.(row.key)).toBeNull();
  });
});

describe("supervision reads, replies, notifications and pdf", () => {
  it("marks a read only from the detail call, chains replies, and notifies except the muted", async () => {
    const key = randomUUID();
    await stageVerified(ids.supervisor, key, 2);
    const created = await syncSupervision(actor(ids.supervisor, companyId, "SUPERVISOR"), {
      projectId,
      idempotencyKey: key,
      startedAt: new Date().toISOString(),
      clientCapturedAt: new Date().toISOString(),
      observations: [
        { segmentId, priority: "CRITICAL", description: "Una", photos: [{ clientPhotoId: "ph-0" }] },
        { segmentId: null, priority: "LOW", description: "Dos", photos: [{ clientPhotoId: "ph-1" }] },
      ],
    });
    if (!created.ok) throw new Error("expected a supervision");
    const notes = await prisma.notification.findMany({ where: { projectId, eventKey: "supervision.created", link: { contains: created.id } } });
    expect(notes.some((note) => note.userId === ids.supervisor)).toBe(false);
    expect(notes.length).toBeGreaterThan(0);
    expect(notes[0].body).toContain("1");

    await prisma.user.update({ where: { id: ids.resident }, data: { mutedEventKeys: ["supervision.created"] } });
    const mutedKey = randomUUID();
    await stageVerified(ids.supervisor, mutedKey, 1);
    const muted = await syncSupervision(actor(ids.supervisor, companyId, "SUPERVISOR"), {
      projectId,
      idempotencyKey: mutedKey,
      startedAt: new Date().toISOString(),
      clientCapturedAt: new Date().toISOString(),
      observations: observationsFor(1, 1),
    });
    if (!muted.ok) throw new Error("expected a supervision");
    const mutedNotes = await prisma.notification.findMany({ where: { eventKey: "supervision.created", link: { contains: muted.id }, userId: ids.resident } });
    expect(mutedNotes).toHaveLength(0);
    await prisma.user.update({ where: { id: ids.resident }, data: { mutedEventKeys: [] } });

    await listSupervisions(actor(ids.resident, companyId, "RESIDENT"), projectId, 1);
    expect(await prisma.supervisionRead.count({ where: { supervisionId: created.id } })).toBe(0);
    expect(await markSupervisionRead(actor(ids.resident, companyId, "RESIDENT"), created.id)).toBe(true);
    const first = await prisma.supervisionRead.findUnique({ where: { supervisionId_userId: { supervisionId: created.id, userId: ids.resident } } });
    await markSupervisionRead(actor(ids.resident, companyId, "RESIDENT"), created.id);
    const second = await prisma.supervisionRead.findUnique({ where: { supervisionId_userId: { supervisionId: created.id, userId: ids.resident } } });
    expect(second?.readAt.getTime()).toBe(first?.readAt.getTime());

    await replyToSupervision(actor(ids.resident, companyId, "RESIDENT"), created.id, "b".repeat(MAX_REPLY));
    await expect(replyToSupervision(actor(ids.resident, companyId, "RESIDENT"), created.id, "b".repeat(MAX_REPLY + 1))).rejects.toMatchObject({ key: "supervisionTextTooLong" });
    await replyToSupervision(actor(ids.admin, companyId, "ADMIN"), created.id, "Visto");
    const replies = await prisma.supervisionReply.findMany({ where: { supervisionId: created.id }, orderBy: { position: "asc" } });
    expect(verifyReplyChain(created.id, replies, GENESIS_HASH)).toBe(true);
    const tampered = replies.map((reply, index) => index === 0 ? { ...reply, text: "cambiada" } : reply);
    expect(verifyReplyChain(created.id, tampered, GENESIS_HASH)).toBe(false);
    const swapped = [replies[1], replies[0]];
    expect(verifyReplyChain(created.id, swapped, GENESIS_HASH)).toBe(false);

    const replyNotes = await prisma.notification.findMany({ where: { eventKey: "supervision.replied", link: { contains: created.id } } });
    expect(replyNotes.some((note) => note.userId === ids.supervisor)).toBe(true);
    expect(replyNotes.some((note) => note.userId === ids.resident)).toBe(true);
    expect(replyNotes.some((note) => note.userId === ids.admin)).toBe(false);

    authMock.mockResolvedValue({ user: { id: ids.resident, companyId, role: "RESIDENT" } });
    const pdf = await getPdf(new Request("http://localhost/pdf"), { params: Promise.resolve({ id: created.id }) });
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get("Content-Type")).toBe("application/pdf");
    expect(pdf.headers.get("Cache-Control")).toBe("private, no-store");
    authMock.mockResolvedValue(null);
    expect((await getPdf(new Request("http://localhost/pdf"), { params: Promise.resolve({ id: created.id }) })).status).toBe(401);
    authMock.mockResolvedValue({ user: { id: ids.outsider, companyId: otherCompanyId, role: "ADMIN" } });
    expect((await getPdf(new Request("http://localhost/pdf"), { params: Promise.resolve({ id: created.id }) })).status).toBe(404);
    expect(INCLUDE_COMPANY_SEAL).toBe(false);
  });


  it("builds a 200-observation 300-photo PDF and syncs that supervision", async () => {
    const key = randomUUID();
    const stagedRows = await stageVerified(ids.admin, key, 300);
    const photoIds = stagedRows.map((row) => row.clientPhotoId);
    const observations: SyncObservationInput[] = [];
    let cursor = 0;
    for (let i = 0; i < 200; i++) {
      const take = i < 100 ? 2 : 1;
      observations.push({
        segmentId: null,
        priority: i % 17 === 0 ? "CRITICAL" : "MEDIUM",
        description: `Obs ${i}`,
        photos: photoIds.slice(cursor, cursor + take).map((clientPhotoId) => ({ clientPhotoId })),
      });
      cursor += take;
    }
    const started = Date.now();
    const result = await syncSupervision(actor(ids.admin, companyId, "ADMIN"), {
      projectId,
      idempotencyKey: key,
      startedAt: new Date().toISOString(),
      clientCapturedAt: new Date().toISOString(),
      observations,
    });
    const syncMs = Date.now() - started;
    expect(result.ok && result.created).toBe(true);

    const pdfStarted = Date.now();
    const built = await buildSupervisionPdf({
      projectName: "Obra",
      title: "Supervisión",
      authorLine: "Ada",
      summaryHeading: "Resumen",
      repliesHeading: "Respuestas",
      signatureHeading: "Firma",
      noReplies: "Ninguna",
      missingPhoto: "Sin foto",
      missingSignature: "Sin firma",
      columns: { bloque: "Bloque", low: "Leve", medium: "Media", critical: "Crítica" },
      summary: [{ bloque: "Sin bloque", low: 0, medium: 190, critical: 10 }],
      observations: observations.map((observation, index) => ({
        number: index + 1,
        bloque: "Sin bloque",
        priority: observation.priority,
        description: observation.description,
        photos: observation.photos.map(() => jpeg(8, 8, 12_000)),
      })),
      replies: [],
      signaturePng: PNG,
    });
    const pdfMs = Date.now() - pdfStarted;
    const previous = JSON.parse(await import("node:fs/promises").then((fs) => fs.readFile("e2e/artifacts/q12-timing.json", "utf8").catch(() => "{}")));
    await mkdir("e2e/artifacts", { recursive: true });
    await writeFile("e2e/artifacts/q12-timing.json", JSON.stringify({ ...previous, syncMs, pdfBytes: built.length, pdfMs }, null, 2));
    expect(syncMs).toBeLessThan(30_000);
    expect(built.length).toBeGreaterThan(1000);
    expect(built.subarray(0, 4).toString()).toBe("%PDF");
  });
});
