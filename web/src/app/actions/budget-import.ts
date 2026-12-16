"use server";

import { createHash, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { storage } from "@/lib/storage";
import { requireFreshSession } from "@/lib/auth/session";
import { requireProjectStructureAccess } from "@/lib/authz/projects";
import { writeAudit } from "@/lib/audit/log";
import { notifyEvent } from "@/lib/notifications/events";
import { messageFields } from "@/lib/notifications/messages";
import { UserError } from "@/lib/errors/user-error";
import { GENERATED_KEY_RE, verifyUploadGrant } from "@/lib/uploads/grant";
import { contentTypeForKey } from "@/lib/storage/mime";
import { sanitizeFileName } from "@/lib/storage/filename";
import { DESCRIPTION_MAX, FILE_MAX_BYTES, NAME_MAX, QUANTITY_ABS_MAX, fold } from "@/lib/budget/cells";
import { budgetContentType, inspectBudgetBytes } from "@/lib/budget/file";

const LINE_MAX = 1000;
const CODE_MAX = 80;
const UNIT_MAX = 40;
const SOURCE_MAX = 120;
const TAG_MAX = 50;

export type BudgetLineInput = {
  segmentId: string | null;
  segmentName: string;
  name: string;
  budgetCode: string;
  budgetDescription: string;
  budgetUnit: string;
  budgetQuantity: string | null;
  budgetSource: string;
  tags: string[];
};

export type BudgetActionResult<T> = ({ ok: true } & T) | { ok: false; errorKey: string };

function fail(error: unknown): BudgetActionResult<never> {
  if (error instanceof UserError) return { ok: false, errorKey: error.key };
  if (error instanceof Error && (error.message === "Forbidden" || error.message === "Unauthorized")) {
    return { ok: false, errorKey: "unauthorized" };
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return { ok: false, errorKey: "budgetDuplicate" };
  }
  console.error("[budget-import]", error);
  return { ok: false, errorKey: "generic" };
}

async function readStored(key: string): Promise<Buffer> {
  const stream = await storage.get(key);
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream as Readable) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > FILE_MAX_BYTES + 1) {
      chunks.push(buf.subarray(0, Math.max(0, FILE_MAX_BYTES + 1 - (total - buf.length))));
      if ("destroy" in stream && typeof stream.destroy === "function") stream.destroy();
      break;
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

async function isKeyRegistered(key: string): Promise<boolean> {
  const existing = await prisma.document.findFirst({
    where: { OR: [{ url: `/api/media/${key}` }, { thumbKey: key }] },
    select: { id: true },
  });
  return existing != null;
}

async function removeUnregistered(key: string): Promise<void> {
  if (!(await isKeyRegistered(key))) {
    await storage.remove(key).catch(() => {});
  }
}

async function alreadyImported(projectId: string, sha256: string): Promise<boolean> {
  const prior = await prisma.budgetImport.findFirst({
    where: { projectId, document: { sha256, kind: "PRESUPUESTO" } },
    select: { id: true },
  });
  return Boolean(prior);
}

async function recordDocument(input: {
  projectId: string;
  userId: string;
  key: string;
  sha256: string;
  fileName: string | null;
}): Promise<{ documentId: string; alreadyImported: boolean }> {
  const duplicate = await alreadyImported(input.projectId, input.sha256);
  const document = await prisma.document.create({
    data: {
      projectId: input.projectId,
      kind: "PRESUPUESTO",
      title: input.fileName,
      fileName: input.fileName,
      url: `/api/media/${input.key}`,
      sha256: input.sha256,
      fileType: "SPREADSHEET",
      uploadedById: input.userId,
    },
    select: { id: true },
  });
  return { documentId: document.id, alreadyImported: duplicate };
}

export async function storeBudgetFile(projectId: string, file: File): Promise<BudgetActionResult<{ documentId: string; alreadyImported: boolean }>> {
  try {
    const user = await requireFreshSession();
    await requireProjectStructureAccess({ id: user.id, companyId: user.companyId, role: user.role }, projectId);
    if (file.size <= 0 || file.size > FILE_MAX_BYTES) throw new UserError("budgetFileTooBig");
    const contentType = budgetContentType(file.name, file.type);
    if (!contentType) throw new UserError("budgetFileType");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const verdict = inspectBudgetBytes(bytes, contentType);
    if (verdict === "password") throw new UserError("budgetPassword");
    if (verdict === "size") throw new UserError("budgetFileTooBig");
    if (verdict !== "ok") throw new UserError("budgetFileType");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const saved = await storage.put({ buffer: Buffer.from(bytes), filename: file.name, contentType });
    const recorded = await recordDocument({
      projectId,
      userId: user.id,
      key: saved.key,
      sha256,
      fileName: sanitizeFileName(file.name),
    });
    revalidatePath(`/app/projects/${projectId}`);
    return { ok: true, ...recorded };
  } catch (error) {
    return fail(error);
  }
}

export async function finalizeBudgetUpload(input: {
  projectId: string;
  key: string;
  fileType: string;
  exp: number;
  token: string;
  sha256?: string;
  fileName: string;
}): Promise<BudgetActionResult<{ documentId: string; alreadyImported: boolean }>> {
  try {
    const user = await requireFreshSession();
    await requireProjectStructureAccess({ id: user.id, companyId: user.companyId, role: user.role }, input.projectId);
    const clientSha256 = typeof input.sha256 === "string" && input.sha256.trim() !== ""
      ? input.sha256.trim().toLowerCase()
      : null;
    if (
      input.fileType !== "SPREADSHEET"
      || !GENERATED_KEY_RE.test(input.key)
      || (clientSha256 !== null && !/^[0-9a-f]{64}$/.test(clientSha256))
    ) {
      throw new UserError("invalidRequest");
    }
    if (!verifyUploadGrant(user.id, input.projectId, input)) throw new UserError("unauthorized");
    // Reject grant replays before touching storage so a replay can never
    // delete an object that a previously registered document already references.
    if (await isKeyRegistered(input.key)) throw new UserError("invalidRequest");
    const contentType = contentTypeForKey(input.key);
    if (!contentType || !budgetContentType(input.fileName || input.key, contentType)) {
      await removeUnregistered(input.key);
      throw new UserError("budgetFileType");
    }
    const bytes = await readStored(input.key);
    const verdict = inspectBudgetBytes(bytes, contentType);
    if (verdict !== "ok") {
      await removeUnregistered(input.key);
      throw new UserError(verdict === "password" ? "budgetPassword" : verdict === "size" ? "budgetFileTooBig" : "budgetFileType");
    }
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    if (clientSha256 !== null && clientSha256 !== sha256) {
      await removeUnregistered(input.key);
      throw new UserError("invalidRequest");
    }
    if (await isKeyRegistered(input.key)) throw new UserError("invalidRequest");
    const recorded = await recordDocument({
      projectId: input.projectId,
      userId: user.id,
      key: input.key,
      sha256,
      fileName: sanitizeFileName(input.fileName),
    });
    revalidatePath(`/app/projects/${input.projectId}`);
    return { ok: true, ...recorded };
  } catch (error) {
    return fail(error);
  }
}

function cleanLine(raw: BudgetLineInput, index: number) {
  const name = raw.name.replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
  if (!name) throw new UserError("budgetEmptyName");
  const description = raw.budgetDescription.replace(/\r\n/g, "\n").trim().slice(0, DESCRIPTION_MAX);
  const code = raw.budgetCode.trim().slice(0, CODE_MAX);
  const unit = raw.budgetUnit.trim().slice(0, UNIT_MAX);
  const source = raw.budgetSource.trim().slice(0, SOURCE_MAX);
  let quantity: Prisma.Decimal | null = null;
  if (raw.budgetQuantity != null && raw.budgetQuantity.trim() !== "") {
    const text = raw.budgetQuantity.trim();
    if (!/^-?\d+(\.\d+)?$/.test(text)) throw new UserError("budgetLineInvalid");
    const value = Number(text);
    if (!Number.isFinite(value) || Math.abs(value) > QUANTITY_ABS_MAX) throw new UserError("budgetLineInvalid");
    quantity = new Prisma.Decimal((Math.round(value * 1000) / 1000).toFixed(3));
  }
  const tags = [...new Set(raw.tags.map((tag) => tag.replace(/\s+/g, " ").trim().slice(0, TAG_MAX)).filter(Boolean))].slice(0, 8);
  const segmentName = raw.segmentName.replace(/\s+/g, " ").trim().slice(0, 120);
  if (!raw.segmentId && !segmentName) throw new UserError("budgetLineInvalid");
  return { index, segmentId: raw.segmentId, segmentName, name, description, code, unit, source, quantity, tags };
}

export async function importBudget(input: {
  projectId: string;
  documentId: string;
  lines: BudgetLineInput[];
}): Promise<BudgetActionResult<{ importId: string; count: number }>> {
  try {
    const user = await requireFreshSession();
    await requireProjectStructureAccess({ id: user.id, companyId: user.companyId, role: user.role }, input.projectId);
    if (input.lines.length === 0 || input.lines.length > LINE_MAX) throw new UserError("budgetTooManyLines");
    const lines = input.lines.map(cleanLine);
    const document = await prisma.document.findFirst({
      where: { id: input.documentId, projectId: input.projectId, kind: "PRESUPUESTO" },
      select: { id: true, budgetImport: { select: { id: true } } },
    });
    if (!document) throw new UserError("budgetNotFound");
    if (document.budgetImport) throw new UserError("budgetDuplicate");

    const project = await prisma.project.findFirst({
      where: { id: input.projectId, companyId: user.companyId },
      select: { id: true, name: true },
    });
    if (!project) throw new UserError("unauthorized");

    const importId = await prisma.$transaction(async (tx) => {
      const segments = await tx.segment.findMany({
        where: { projectId: input.projectId },
        select: { id: true, name: true, closedAt: true, position: true },
      });
      const byId = new Map(segments.map((segment) => [segment.id, segment]));
      const resolved = new Map<string, string>();
      const createdSegmentIds: string[] = [];
      let position = segments.reduce((max, segment) => Math.max(max, segment.position), 0);

      const segmentFor = async (line: ReturnType<typeof cleanLine>) => {
        if (line.segmentId) {
          const segment = byId.get(line.segmentId);
          if (!segment) throw new UserError("budgetLineInvalid");
          if (segment.closedAt) throw new UserError("blockClosedCreate");
          return segment.id;
        }
        const key = fold(line.segmentName);
        const cached = resolved.get(key);
        if (cached) return cached;
        const open = segments.find((segment) => !segment.closedAt && fold(segment.name) === key);
        if (open) {
          resolved.set(key, open.id);
          return open.id;
        }
        if (segments.some((segment) => segment.closedAt && fold(segment.name) === key)) {
          throw new UserError("budgetClosedBlock");
        }
        position += 1;
        const created = await tx.segment.create({
          data: { projectId: input.projectId, name: line.segmentName, position },
          select: { id: true, name: true, closedAt: true, position: true },
        });
        segments.push(created);
        byId.set(created.id, created);
        resolved.set(key, created.id);
        createdSegmentIds.push(created.id);
        return created.id;
      };

      const placed = [];
      for (const line of lines) placed.push({ line, segmentId: await segmentFor(line) });

      const budgetImport = await tx.budgetImport.create({
        data: {
          projectId: input.projectId,
          documentId: document.id,
          importedById: user.id,
          lineCount: placed.length,
          createdSegmentIds,
        },
        select: { id: true },
      });

      const base = Date.now();
      for (const [index, row] of placed.entries()) {
        const partidaId = randomUUID();
        const createdAt = new Date(base + index);
        const inserted = await tx.$executeRaw`
          INSERT INTO "Partida" (
            "id", "projectId", "name", "segmentId", "createdAt",
            "budgetImportId", "budgetCode", "budgetDescription", "budgetUnit", "budgetQuantity", "budgetSource"
          )
          SELECT ${partidaId}, ${input.projectId}, ${row.line.name}, ${row.segmentId}, ${createdAt},
            ${budgetImport.id}, ${row.line.code}, ${row.line.description}, ${row.line.unit},
            ${row.line.quantity}, ${row.line.source}
          WHERE NOT EXISTS (
            SELECT 1 FROM "Segment" s WHERE s."id" = ${row.segmentId} AND s."closedAt" IS NOT NULL
          )`;
        if (inserted === 0) throw new UserError("blockClosedCreate");
        for (const tagName of row.line.tags) {
          const tag = await tx.partidaTag.upsert({
            where: { projectId_name: { projectId: input.projectId, name: tagName } },
            create: { projectId: input.projectId, name: tagName },
            update: {},
          });
          await tx.partidaTagOnPartida.create({ data: { partidaId, tagId: tag.id } });
        }
      }

      await writeAudit(tx, {
        companyId: user.companyId,
        actorId: user.id,
        action: "budget.import",
        targetType: "BudgetImport",
        targetId: budgetImport.id,
        summary: `${placed.length} partidas`,
        metadata: { documentId: document.id, lineCount: placed.length },
      });
      await notifyEvent({
        key: "budget.imported",
        companyId: user.companyId,
        actorId: user.id,
        includeActor: true,
        projectId: input.projectId,
        ...messageFields("budget.imported", { project: project.name, count: String(placed.length) }),
        link: `/app/projects/${input.projectId}`,
      }, tx);
      return budgetImport.id;
    });

    revalidatePath(`/app/projects/${input.projectId}`);
    revalidatePath("/app", "layout");
    return { ok: true, importId, count: lines.length };
  } catch (error) {
    return fail(error);
  }
}

export type UndoBlock =
  | "budgetUndoRegistros"
  | "budgetUndoSignatures"
  | "budgetUndoRequests"
  | "budgetUndoSupervision";

export async function budgetUndoBlock(importId: string, companyId: string): Promise<UndoBlock | "missing" | null> {
  const row = await prisma.budgetImport.findFirst({
    where: { id: importId, project: { companyId } },
    select: {
      partidas: {
        where: { deletedAt: null },
        select: { id: true, segmentId: true },
      },
    },
  });
  if (!row) return "missing";
  const ids = row.partidas.map((partida) => partida.id);
  const segmentIds = [...new Set(row.partidas.map((partida) => partida.segmentId).filter((id): id is string => Boolean(id)))];
  if (ids.length === 0) return null;
  const [registros, signatures, requests, observations] = await Promise.all([
    prisma.registro.count({ where: { partidaId: { in: ids } } }),
    prisma.signature.count({ where: { partidaId: { in: ids } } }),
    prisma.changeRequestPartida.count({ where: { partidaId: { in: ids } } }),
    segmentIds.length
      ? prisma.supervisionObservation.count({ where: { segmentId: { in: segmentIds } } })
      : Promise.resolve(0),
  ]);
  if (registros > 0) return "budgetUndoRegistros";
  if (signatures > 0) return "budgetUndoSignatures";
  if (requests > 0) return "budgetUndoRequests";
  if (observations > 0) return "budgetUndoSupervision";
  return null;
}

export async function undoBudgetImport(importId: string): Promise<BudgetActionResult<{ projectId: string }>> {
  try {
    const user = await requireFreshSession();
    if (user.role !== "ADMIN") throw new UserError("unauthorized");
    const row = await prisma.budgetImport.findFirst({
      where: { id: importId, project: { companyId: user.companyId } },
      select: { id: true, projectId: true, createdSegmentIds: true },
    });
    if (!row) throw new UserError("budgetNotFound");
    const block = await budgetUndoBlock(importId, user.companyId);
    if (block === "missing") throw new UserError("budgetNotFound");
    if (block) throw new UserError(block);

    await prisma.$transaction(async (tx) => {
      const partidas = await tx.partida.findMany({
        where: { budgetImportId: importId, deletedAt: null },
        select: { id: true, segmentId: true },
      });
      await tx.partida.updateMany({
        where: { id: { in: partidas.map((partida) => partida.id) } },
        data: { deletedAt: new Date(), deletedById: user.id },
      });
      for (const segmentId of row.createdSegmentIds) {
        const live = await tx.partida.count({ where: { segmentId, deletedAt: null } });
        const otherHistory = await tx.partida.count({
          where: { segmentId, OR: [{ budgetImportId: null }, { budgetImportId: { not: importId } }] },
        });
        const documents = await tx.document.count({ where: { segmentId } });
        const changes = await tx.changeRequestSegment.count({ where: { segmentId } });
        const observations = await tx.supervisionObservation.count({ where: { segmentId } });
        if (live > 0 || otherHistory > 0 || documents > 0 || changes > 0 || observations > 0) continue;
        await tx.partida.updateMany({ where: { budgetImportId: importId, segmentId }, data: { segmentId: null } });
        await tx.segment.delete({ where: { id: segmentId } });
      }
      await writeAudit(tx, {
        companyId: user.companyId,
        actorId: user.id,
        action: "budget.undo",
        targetType: "BudgetImport",
        targetId: importId,
        summary: `${partidas.length} partidas`,
      });
    });
    revalidatePath(`/app/projects/${row.projectId}`);
    revalidatePath("/app", "layout");
    return { ok: true, projectId: row.projectId };
  } catch (error) {
    return fail(error);
  }
}
