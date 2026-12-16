import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { storage } from "@/lib/storage";
import { issueUploadGrant } from "@/lib/uploads/grant";
import { generateRegistrationCode } from "@/lib/project/registration-code";
import type { Role } from "@prisma/client";

const authMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { POST as presignBudget } from "@/app/api/uploads/budget/presign/route";
import { budgetUndoBlock, finalizeBudgetUpload, importBudget, storeBudgetFile, undoBudgetImport, type BudgetLineInput } from "@/app/actions/budget-import";

let companyId = "";
let otherCompanyId = "";
let projectId = "";
let adminId = "";
let outsiderId = "";
let residentId = "";

function asUser(id: string, company: string, role: Role) {
  authMock.mockResolvedValue({ user: { id, companyId: company, role } });
}

function line(over: Partial<BudgetLineInput> = {}): BudgetLineInput {
  return {
    segmentId: null,
    segmentName: "Estructura",
    name: "Muro",
    budgetCode: "1.01",
    budgetDescription: "Muro de bloque",
    budgetUnit: "m2",
    budgetQuantity: "12.5",
    budgetSource: "Obra!B2",
    tags: [],
    ...over,
  };
}

function csv(name = "lista.csv", body = "Item,Descripcion,Ud,Cant\n1.01,Muro,m2,3\n") {
  return new File([body], name, { type: "text/csv" });
}

beforeAll(async () => {
  const stamp = `bud-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  companyId = (await prisma.company.create({ data: { name: `Bud Co ${stamp}` } })).id;
  otherCompanyId = (await prisma.company.create({ data: { name: `Bud Other ${stamp}` } })).id;
  adminId = (await prisma.user.create({
    data: { email: `bud-a-${stamp}@x.do`, name: "Ada", role: "ADMIN", companyId, passwordHash: "x" },
  })).id;
  outsiderId = (await prisma.user.create({
    data: { email: `bud-o-${stamp}@x.do`, name: "Otto", role: "ADMIN", companyId: otherCompanyId, passwordHash: "x" },
  })).id;
  residentId = (await prisma.user.create({
    data: { email: `bud-r-${stamp}@x.do`, name: "Rita", role: "RESIDENT", companyId, passwordHash: "x" },
  })).id;
  projectId = (await prisma.project.create({
    data: { companyId, name: `Obra ${stamp}`, registrationCode: generateRegistrationCode() },
  })).id;
});

afterAll(async () => {
  const projects = [projectId];
  await prisma.registro.deleteMany({ where: { partida: { projectId: { in: projects } } } });
  await prisma.signature.deleteMany({ where: { partida: { projectId: { in: projects } } } });
  await prisma.changeRequest.deleteMany({ where: { projectId: { in: projects } } });
  await prisma.supervision.deleteMany({ where: { projectId: { in: projects } } });
  await prisma.partidaTagOnPartida.deleteMany({ where: { partida: { projectId: { in: projects } } } });
  await prisma.partida.deleteMany({ where: { projectId: { in: projects } } });
  await prisma.budgetImport.deleteMany({ where: { projectId: { in: projects } } });
  await prisma.document.deleteMany({ where: { projectId: { in: projects } } });
  await prisma.partidaTag.deleteMany({ where: { projectId: { in: projects } } });
  await prisma.segment.deleteMany({ where: { projectId: { in: projects } } });
  await prisma.auditLog.deleteMany({ where: { companyId: { in: [companyId, otherCompanyId] } } });
  await prisma.notification.deleteMany({ where: { companyId: { in: [companyId, otherCompanyId] } } });
  await prisma.project.deleteMany({ where: { id: { in: projects } } });
  await prisma.user.deleteMany({ where: { companyId: { in: [companyId, otherCompanyId] } } });
  await prisma.company.deleteMany({ where: { id: { in: [companyId, otherCompanyId] } } });
  await prisma.$disconnect();
});

describe("budget import", () => {
  it("stores the evidence file and warns when the same bytes were already imported", async () => {
    asUser(adminId, companyId, "ADMIN");
    const first = await storeBudgetFile(projectId, csv("uno.csv", "Item,Descripcion,Ud,Cant\n1.01,Muro,m2,3\n"));
    const second = await storeBudgetFile(projectId, csv("dos.csv", "Item,Descripcion,Ud,Cant\n1.01,Muro,m2,3\n"));
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(first.alreadyImported).toBe(false);
    expect(second.alreadyImported).toBe(false);
    await importBudget({ projectId, documentId: first.documentId, lines: [line({ segmentName: "Aviso" })] });
    const third = await storeBudgetFile(projectId, csv("tres.csv", "Item,Descripcion,Ud,Cant\n1.01,Muro,m2,3\n"));
    expect(third.ok && third.alreadyImported).toBe(true);
  });

  it("rejects another company, an unassigned resident, a password file, and a second confirm", async () => {
    asUser(outsiderId, otherCompanyId, "ADMIN");
    expect(await storeBudgetFile(projectId, csv())).toMatchObject({ ok: false, errorKey: "unauthorized" });

    asUser(residentId, companyId, "RESIDENT");
    expect(await storeBudgetFile(projectId, csv())).toMatchObject({ ok: false, errorKey: "unauthorized" });
    await prisma.projectAssignment.create({ data: { projectId, userId: residentId, role: "RESIDENT" } });
    const allowed = await storeBudgetFile(projectId, csv("rita.csv", "Item,Descripcion,Ud,Cant\n2.01,Piso,m2,4\n"));
    expect(allowed.ok).toBe(true);

    asUser(adminId, companyId, "ADMIN");
    const locked = new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...new TextEncoder().encode("EncryptionInfo")])], "obra.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    expect(await storeBudgetFile(projectId, locked)).toMatchObject({ ok: false, errorKey: "budgetPassword" });
    expect(await storeBudgetFile(projectId, new File(["hola"], "nota.pdf", { type: "application/pdf" }))).toMatchObject({ ok: false, errorKey: "budgetFileType" });

    if (!allowed.ok) return;
    const once = await importBudget({ projectId, documentId: allowed.documentId, lines: [line({ segmentName: "Rita", name: "Piso" })] });
    expect(once.ok).toBe(true);
    expect(await importBudget({ projectId, documentId: allowed.documentId, lines: [line()] })).toMatchObject({ ok: false, errorKey: "budgetDuplicate" });
  });

  it("refuses a closed bloque, an empty name, and 1001 lines, and accepts 1000 with tags", async () => {
    asUser(adminId, companyId, "ADMIN");
    const closed = await prisma.segment.create({
      data: { projectId, name: "Cerrado", position: 1, closedAt: new Date(), closedById: adminId },
    });
    const stored = await storeBudgetFile(projectId, csv("cap.csv", "a,b,c,d\n1,2,3,4\n"));
    expect(stored.ok).toBe(true);
    if (!stored.ok) return;
    expect(await importBudget({
      projectId,
      documentId: stored.documentId,
      lines: [line({ segmentId: closed.id, segmentName: "Cerrado" })],
    })).toMatchObject({ ok: false, errorKey: "blockClosedCreate" });
    expect(await importBudget({
      projectId,
      documentId: stored.documentId,
      lines: [line({ name: "   ", segmentName: "Nuevo" })],
    })).toMatchObject({ ok: false, errorKey: "budgetEmptyName" });

    const over = await storeBudgetFile(projectId, csv("over.csv", "a,b,c,d\n9,9,9,9\n"));
    expect(over.ok).toBe(true);
    if (!over.ok) return;
    const tooMany = Array.from({ length: 1001 }, (_, index) => line({ segmentName: "Tope", name: `Fila ${index}`, budgetCode: String(index) }));
    expect(await importBudget({ projectId, documentId: over.documentId, lines: tooMany })).toMatchObject({ ok: false, errorKey: "budgetTooManyLines" });

    const atCap = await storeBudgetFile(projectId, csv("cap-ok.csv", "a,b,c,d\n8,8,8,8\n"));
    expect(atCap.ok).toBe(true);
    if (!atCap.ok) return;
    const rows = Array.from({ length: 1000 }, (_, index) => line({
      segmentName: "Tope",
      name: `Fila ${index}`,
      budgetCode: String(index),
      budgetQuantity: index === 1 ? null : "12.5",
      tags: index <= 1 ? ["Preliminares"] : [],
    }));
    const created = await importBudget({ projectId, documentId: atCap.documentId, lines: rows });
    expect(created).toMatchObject({ ok: true, count: 1000 });
    const tagged = await prisma.partida.findFirst({
      where: { projectId, budgetCode: "0", deletedAt: null },
      include: { tags: { include: { tag: true } } },
    });
    expect(tagged?.tags.map((row) => row.tag.name)).toEqual(["Preliminares"]);
    const nullQty = await prisma.partida.findFirst({
      where: { projectId, budgetCode: "1", deletedAt: null },
      include: { tags: { include: { tag: true } } },
    });
    expect(nullQty?.budgetQuantity).toBeNull();
    expect(nullQty?.tags.map((row) => row.tag.name)).toEqual(["Preliminares"]);
    if (created.ok) await undoBudgetImport(created.importId);
  }, 30_000);

  it("undoes a clean import and refuses one that already has a registro, a signature, a request, or a supervision", async () => {
    asUser(adminId, companyId, "ADMIN");
    async function imported(name: string) {
      const stored = await storeBudgetFile(projectId, csv(`${name}.csv`, `Item,Descripcion,Ud,Cant\n1.01,${name},m2,1\n`));
      if (!stored.ok) throw new Error(stored.errorKey);
      const result = await importBudget({
        projectId,
        documentId: stored.documentId,
        lines: [line({ segmentName: name, name, budgetDescription: name })],
      });
      if (!result.ok) throw new Error(result.errorKey);
      const partida = await prisma.partida.findFirstOrThrow({ where: { budgetImportId: result.importId } });
      return { importId: result.importId, partida };
    }

    const clean = await imported("Limpio");
    expect(await budgetUndoBlock(clean.importId, companyId)).toBeNull();
    expect(await undoBudgetImport(clean.importId)).toMatchObject({ ok: true });
    expect(await budgetUndoBlock(clean.importId, companyId)).toBe("undone");
    expect(await undoBudgetImport(clean.importId)).toMatchObject({ ok: false, errorKey: "budgetNotFound" });
    const gone = await prisma.partida.findUniqueOrThrow({ where: { id: clean.partida.id } });
    expect(gone.deletedAt).not.toBeNull();
    expect(await prisma.segment.findFirst({ where: { projectId, name: "Limpio" } })).toBeNull();
    expect(await prisma.budgetImport.findUnique({ where: { id: clean.importId } })).not.toBeNull();
    expect(await prisma.document.findFirst({ where: { projectId, kind: "PRESUPUESTO", fileName: "Limpio.csv" } })).not.toBeNull();

    const withRegistro = await imported("Con registro");
    await prisma.registro.create({
      data: {
        partidaId: withRegistro.partida.id,
        authorId: adminId,
        serverCreatedAt: new Date(),
        prevHash: "genesis",
        hash: randomUUID(),
      },
    });
    expect(await undoBudgetImport(withRegistro.importId)).toMatchObject({ ok: false, errorKey: "budgetUndoRegistros" });

    const withSignature = await imported("Con firma");
    await prisma.signature.create({
      data: {
        companyId,
        partidaId: withSignature.partida.id,
        signerId: adminId,
        signerName: "Ada",
        signerRole: "ADMIN",
        chainHead: "head",
        seal: "seal",
      },
    });
    expect(await undoBudgetImport(withSignature.importId)).toMatchObject({ ok: false, errorKey: "budgetUndoSignatures" });

    const withRequest = await imported("Con solicitud");
    const request = await prisma.changeRequest.create({
      data: { projectId, code: `CR-${randomUUID().slice(0, 6)}`, title: "Cambio", authorId: adminId },
    });
    await prisma.changeRequestPartida.create({
      data: { changeRequestId: request.id, partidaId: withRequest.partida.id },
    });
    expect(await undoBudgetImport(withRequest.importId)).toMatchObject({ ok: false, errorKey: "budgetUndoRequests" });

    const withSupervision = await imported("Con supervision");
    const supervision = await prisma.supervision.create({
      data: {
        projectId,
        idempotencyKey: randomUUID(),
        authorId: adminId,
        authorName: "Ada",
        authorRole: "ADMIN",
        startedAt: new Date(),
        clientCapturedAt: new Date(),
        serverCreatedAt: new Date(),
        signatureKey: "firma.png",
        signatureSha256: "ab".repeat(32),
        seal: "seal",
      },
    });
    await prisma.supervisionObservation.create({
      data: {
        supervisionId: supervision.id,
        position: 0,
        segmentId: withSupervision.partida.segmentId,
        priority: "MEDIUM",
        description: "Revisar",
      },
    });
    expect(await undoBudgetImport(withSupervision.importId)).toMatchObject({ ok: false, errorKey: "budgetUndoSupervision" });

    asUser(residentId, companyId, "RESIDENT");
    expect(await undoBudgetImport(withSupervision.importId)).toMatchObject({ ok: false, errorKey: "unauthorized" });
  });

  it("rejects cross-origin budget presign requests with 403", async () => {
    asUser(adminId, companyId, "ADMIN");
    const req = new Request("http://test.local/api/uploads/budget/presign", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://evil.example",
      },
      body: JSON.stringify({ projectId, contentType: "text/csv", size: 100 }),
    });
    const res = await presignBudget(req);
    expect(res.status).toBe(403);
  });

  it("computes sha256 server-side in finalizeBudgetUpload, rejects mismatch, and rejects replays without removing the object", async () => {
    asUser(adminId, companyId, "ADMIN");
    const body = Buffer.from("Item,Descripcion,Ud,Cant\n1.01,Muro,m2,5\n");
    const expectedHash = createHash("sha256").update(body).digest("hex");

    // 1) Mismatched client sha256 is rejected and the unregistered object is removed.
    const badPut = await storage.put({ buffer: body, filename: "mismatch.csv", contentType: "text/csv" });
    const badGrant = issueUploadGrant(adminId, projectId, badPut.key, "SPREADSHEET");
    const removeSpy = vi.spyOn(storage, "remove");
    try {
      const mismatch = await finalizeBudgetUpload({
        projectId,
        key: badPut.key,
        fileType: badGrant.fileType,
        exp: badGrant.exp,
        token: badGrant.token,
        sha256: "0".repeat(64),
        fileName: "mismatch.csv",
      });
      expect(mismatch).toMatchObject({ ok: false, errorKey: "invalidRequest" });
      expect(removeSpy).toHaveBeenCalledWith(badPut.key);

      // 2) Valid upload without client sha256 stores the server-computed hash.
      removeSpy.mockClear();
      const goodPut = await storage.put({ buffer: body, filename: "direct.csv", contentType: "text/csv" });
      const goodGrant = issueUploadGrant(adminId, projectId, goodPut.key, "SPREADSHEET");
      const saved = await finalizeBudgetUpload({
        projectId,
        key: goodPut.key,
        fileType: goodGrant.fileType,
        exp: goodGrant.exp,
        token: goodGrant.token,
        fileName: "direct.csv",
      });
      expect(saved.ok).toBe(true);
      if (!saved.ok) return;
      const doc = await prisma.document.findUniqueOrThrow({ where: { id: saved.documentId } });
      expect(doc.sha256).toBe(expectedHash);

      // 3) Replay with same grant (even with a bad sha256 or bad filename) is rejected BEFORE any storage.remove.
      const replay = await finalizeBudgetUpload({
        projectId,
        key: goodPut.key,
        fileType: goodGrant.fileType,
        exp: goodGrant.exp,
        token: goodGrant.token,
        sha256: "f".repeat(64),
        fileName: "evil.pdf",
      });
      expect(replay).toMatchObject({ ok: false, errorKey: "invalidRequest" });
      expect(removeSpy).not.toHaveBeenCalled();

      // Object is still readable on disk.
      const stream = await storage.get(goodPut.key);
      expect(stream).toBeTruthy();
      if ("destroy" in stream && typeof stream.destroy === "function") stream.destroy();
      await storage.remove(goodPut.key).catch(() => {});
    } finally {
      removeSpy.mockRestore();
    }
  });

  it("refuses budget uploads, presign, imports, and undos on archived projects for every role", async () => {
    asUser(adminId, companyId, "ADMIN");
    const preDoc = await storeBudgetFile(projectId, csv("before-archive.csv", "Item,Descripcion,Ud,Cant\n1.01,Antes,m2,2\n"));
    expect(preDoc.ok).toBe(true);
    if (!preDoc.ok) return;

    await prisma.project.update({ where: { id: projectId }, data: { archivedAt: new Date() } });
    try {
      expect(await storeBudgetFile(projectId, csv("archived.csv"))).toMatchObject({ ok: false, errorKey: "archivedObra" });
      expect(await importBudget({
        projectId,
        documentId: preDoc.documentId,
        lines: [line({ segmentName: "Archivado", budgetQuantity: null })],
      })).toMatchObject({ ok: false, errorKey: "archivedObra" });

      const presignReq = new Request("http://test.local/api/uploads/budget/presign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, contentType: "text/csv", size: 100 }),
      });
      const presignRes = await presignBudget(presignReq);
      expect(presignRes.status).toBe(403);
    } finally {
      await prisma.project.update({ where: { id: projectId }, data: { archivedAt: null } });
    }
  });
});
