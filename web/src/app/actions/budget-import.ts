"use server";

import { createHash, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { Prisma, type Role } from "@prisma/client";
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

async function requireActiveProject(
  user: { id: string; companyId: string; role: Role },
  projectId: string,
): Promise<{ id: string; name: string }> {
  await requireProjectStructureAccess(user, projectId);
  const project = await prisma.project.findFirst({
    where: { id: projectId, companyId: user.companyId },
    select: { id: true, name: true, archivedAt: true },
  });
  if (!project) throw new UserError("unauthorized");
  if (project.archivedAt) throw new UserError("archivedObra");
  return { id: project.id, name: project.name };
}

export async function storeBudgetFile(projectId: string, file: File): Promise<BudgetActionResult<{ documentId: string; alreadyImported: boolean }>> {
  try {
    const user = await requireFreshSession();
    await requireActiveProject({ id: user.id, companyId: user.companyId, role: user.role }, projectId);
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
    await requireActiveProject({ id: user.id, companyId: user.companyId, role: user.role }, input.projectId);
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
    const project = await requireActiveProject({ id: user.id, companyId: user.companyId, role: user.role }, input.projectId);
    if (input.lines.length === 0 || input.lines.length > LINE_MAX) throw new UserError("budgetTooManyLines");
    const lines = input.lines.map(cleanLine);
    const document = await prisma.document.findFirst({
      where: { id: input.documentId, projectId: input.projectId, kind: "PRESUPUESTO" },
      select: { id: true, budgetImport: { select: { id: true } } },
    });
    if (!document) throw new UserError("budgetNotFound");
    if (document.budgetImport) throw new UserError("budgetDuplicate");

    const importId = await prisma.$transaction(async (tx) => {
      const currentProject = await tx.$queryRaw<Array<{ id: string; archivedAt: Date | null }>>`
        SELECT "id", "archivedAt" FROM "Project"
        WHERE "id" = ${input.projectId} AND "companyId" = ${user.companyId}
        FOR SHARE
      `;
      if (!currentProject[0]) throw new UserError("unauthorized");
      if (currentProject[0].archivedAt) throw new UserError("archivedObra");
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
      const ids: string[] = [];
      const names: string[] = [];
      const segmentIds: string[] = [];
      const createdAts: string[] = [];
      const codes: string[] = [];
      const descriptions: string[] = [];
      const units: string[] = [];
      const quantities: Array<string | null> = [];
      const sources: string[] = [];

      for (const [index, row] of placed.entries()) {
        ids.push(randomUUID());
        names.push(row.line.name);
        segmentIds.push(row.segmentId);
        createdAts.push(new Date(base + index).toISOString());
        codes.push(row.line.code);
        descriptions.push(row.line.description);
        units.push(row.line.unit);
        quantities.push(row.line.quantity ? row.line.quantity.toFixed(3) : null);
        sources.push(row.line.source);
      }

      const inserted = await tx.$executeRaw`
        INSERT INTO "Partida" (
          "id", "projectId", "name", "segmentId", "createdAt",
          "budgetImportId", "budgetCode", "budgetDescription", "budgetUnit", "budgetQuantity", "budgetSource"
        )
        SELECT
          u.id,
          ${input.projectId},
          u.name,
          u.segment_id,
          (u.created_at::timestamptz AT TIME ZONE 'UTC'),
          ${budgetImport.id},
          u.budget_code,
          u.budget_description,
          u.budget_unit,
          u.budget_quantity::numeric(14,3),
          u.budget_source
        FROM UNNEST(
          ${ids}::text[],
          ${names}::text[],
          ${segmentIds}::text[],
          ${createdAts}::text[],
          ${codes}::text[],
          ${descriptions}::text[],
          ${units}::text[],
          ${quantities}::text[],
          ${sources}::text[]
        ) AS u(
          id, name, segment_id, created_at,
          budget_code, budget_description, budget_unit, budget_quantity, budget_source
        )
        WHERE NOT EXISTS (
          SELECT 1 FROM "Segment" s WHERE s."id" = u.segment_id AND s."closedAt" IS NOT NULL
        )`;
      if (inserted !== placed.length) throw new UserError("blockClosedCreate");

      const distinctTags = [...new Set(placed.flatMap((row) => row.line.tags))];
      if (distinctTags.length > 0) {
        await tx.partidaTag.createMany({
          data: distinctTags.map((name) => ({ projectId: input.projectId, name })),
          skipDuplicates: true,
        });
        const tagRows = await tx.partidaTag.findMany({
          where: { projectId: input.projectId, name: { in: distinctTags } },
          select: { id: true, name: true },
        });
        const tagIdByName = new Map(tagRows.map((tag) => [tag.name, tag.id]));
        const tagLinks: Array<{ partidaId: string; tagId: string }> = [];
        for (let i = 0; i < placed.length; i += 1) {
          const partidaId = ids[i];
          for (const tagName of placed[i].line.tags) {
            const tagId = tagIdByName.get(tagName);
            if (tagId) tagLinks.push({ partidaId, tagId });
          }
        }
        if (tagLinks.length > 0) {
          await tx.partidaTagOnPartida.createMany({ data: tagLinks, skipDuplicates: true });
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
    }, { timeout: 30_000, maxWait: 10_000 });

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

async function checkBudgetUndoBlock(
  db: Prisma.TransactionClient | typeof prisma,
  importId: string,
  companyId: string,
): Promise<UndoBlock | "missing" | "undone" | null> {
  const row = await db.budgetImport.findFirst({
    where: { id: importId, project: { companyId } },
    select: {
      partidas: {
        where: { deletedAt: null },
        select: { id: true, segmentId: true },
      },
    },
  });
  if (!row) return "missing";
  const undone = await db.auditLog.findFirst({
    where: { companyId, action: "budget.undo", targetType: "BudgetImport", targetId: importId },
    select: { id: true },
  });
  if (undone) return "undone";
  const ids = row.partidas.map((partida) => partida.id);
  const segmentIds = [...new Set(row.partidas.map((partida) => partida.segmentId).filter((id): id is string => Boolean(id)))];
  if (ids.length === 0) return null;
  const [registros, signatures, requests, observations] = await Promise.all([
    db.registro.count({ where: { partidaId: { in: ids } } }),
    db.signature.count({ where: { partidaId: { in: ids } } }),
    db.changeRequestPartida.count({ where: { partidaId: { in: ids } } }),
    segmentIds.length
      ? db.supervisionObservation.count({ where: { segmentId: { in: segmentIds } } })
      : Promise.resolve(0),
  ]);
  if (registros > 0) return "budgetUndoRegistros";
  if (signatures > 0) return "budgetUndoSignatures";
  if (requests > 0) return "budgetUndoRequests";
  if (observations > 0) return "budgetUndoSupervision";
  return null;
}

export async function budgetUndoBlock(importId: string, companyId: string): Promise<UndoBlock | "missing" | "undone" | null> {
  return checkBudgetUndoBlock(prisma, importId, companyId);
}

export async function undoBudgetImport(importId: string): Promise<BudgetActionResult<{ projectId: string }>> {
  try {
    const user = await requireFreshSession();
    if (user.role !== "ADMIN") throw new UserError("unauthorized");

    const projectId = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<
        Array<{ id: string; projectId: string; createdSegmentIds: string[]; archivedAt: Date | null }>
      >`
        SELECT bi."id", bi."projectId", bi."createdSegmentIds", p."archivedAt"
        FROM "BudgetImport" bi
        JOIN "Project" p ON p."id" = bi."projectId"
        WHERE bi."id" = ${importId} AND p."companyId" = ${user.companyId}
        FOR UPDATE OF bi
      `;
      const row = locked[0];
      if (!row) throw new UserError("budgetNotFound");
      if (row.archivedAt) throw new UserError("archivedObra");
      const block = await checkBudgetUndoBlock(tx, importId, user.companyId);
      if (block === "missing" || block === "undone") throw new UserError("budgetNotFound");
      if (block) throw new UserError(block);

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
      return row.projectId;
    }, { timeout: 30_000, maxWait: 10_000 });
    revalidatePath(`/app/projects/${projectId}`);
    revalidatePath("/app", "layout");
    return { ok: true, projectId };
  } catch (error) {
    return fail(error);
  }
}
