"use server";
import { messageFields } from "@/lib/notifications/messages";
import { prisma } from "@/lib/db";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Prisma, Role, TokenPurpose } from "@prisma/client";
import { parseEntityName, parseSegment } from "@/lib/registro/validate";
import { retryOnConflict } from "@/lib/registro/retry";
import { resolveSegment } from "@/lib/project/segments";
import { requireProjectStructureAccess } from "@/lib/authz/projects";
import { writeAudit } from "@/lib/audit/log";
import { mailer, sendBestEffort } from "@/lib/email";
import { accountActivationEmail, emailChangedNoticeEmail, passwordResetLinkEmail } from "@/lib/email/templates";
import { createActivationToken, activationUrl, createToken, resetUrl } from "@/lib/auth/tokens";
import { requireFreshSession } from "@/lib/auth/session";
import { parseEmail } from "@/lib/auth/email";
import { createNotifications } from "@/lib/notifications/create";
import { notifyEvent } from "@/lib/notifications/events";
import { generateRegistrationCode } from "@/lib/project/registration-code";
import { storage } from "@/lib/storage";
import { uploadBrandedImage } from "@/lib/storage/image-upload";
import { removeReplacedObject } from "@/lib/storage/remove-replaced";
import { dueDateIso, parseDueDate } from "@/lib/partida/due-date";
import { writeDueDateAudit } from "@/lib/partida/due-date-audit";
import { UserError } from "@/lib/errors/user-error";
import { formResult, type FormError } from "@/lib/errors/form-result";

/** Cookie name shared with the admin page to flash the reset-link-sent confirmation. */
const RESET_SENT_COOKIE = "r360_reset_sent";

const ADMIN_ROLES: Role[] = [Role.ADMIN, Role.MANAGER];

/** Require a signed-in user; returns their tenant + role. */
async function requireSession() {
  const user = await requireFreshSession();
  return { id: user.id, companyId: user.companyId, role: user.role };
}

/** Require a user who may administer the company (ADMIN or MANAGER). */
async function requireAdmin() {
  const ctx = await requireSession();
  if (!ADMIN_ROLES.includes(ctx.role)) throw new Error("Forbidden");
  return ctx;
}

// WS4A: ownerName is the obra's client/owner — free text (least-complex
// model), NOT an address and NOT a user relation. Description is unchanged
// (a general description, not an address either). Both optional; legacy
// projects simply have ownerName == null.
function parseOwnerName(raw: FormDataEntryValue | null): string | null {
  const v = String(raw ?? "").trim().replace(/\s+/g, " ");
  if (!v) return null;
  if (v.length > 120) throw new UserError("ownerNameTooLong");
  return v;
}

export async function createProject(formData: FormData) {
  const { id: actorId, companyId } = await requireAdmin();
  const name = parseEntityName(formData.get("name"), "project");
  const description = String(formData.get("description") ?? "").trim() || null;
  const ownerName = parseOwnerName(formData.get("ownerName"));
  const cover = formData.get("cover");
  const coverImageKey = cover instanceof File && cover.size > 0
    ? await uploadBrandedImage(cover, storage)
    : null;
  await retryOnConflict(() => prisma.$transaction(async (tx) => {
    const project = await tx.project.create({
      data: {
        companyId,
        name,
        description,
        ownerName,
        registrationCode: generateRegistrationCode(),
        coverImageKey,
      },
    });
    await writeAudit(tx, {
      companyId,
      actorId,
      action: "project.created",
      targetType: "Project",
      targetId: project.id,
      summary: `Obra creada: ${project.name}`,
    });
    return project;
  }));
  revalidatePath("/app");
  revalidatePath("/app/obras");
}

export async function createPartida(formData: FormData) {
  const user = await requireSession();
  const projectId = String(formData.get("projectId"));
  await requireProjectStructureAccess(user, projectId);
  const name = parseEntityName(formData.get("name"), "partida");
  const { id: segmentId } = await resolveSegment(projectId, parseSegment(formData.get("segment")));
  // Lifecycle (WS4C): a closed block rejects new partidas — server-enforced,
  // independent of whatever the UI shows. This pre-check is only a friendly,
  // fast-path error message; the atomic guard below is what actually enforces
  // it against a concurrent closeSegment (SERIALIZABLE closeSegment's SSI does
  // not see a plain read-committed insert from this action, so the create
  // itself must re-check closedAt atomically at insert time).
  if (segmentId) {
    const segment = await prisma.segment.findUnique({ where: { id: segmentId }, select: { closedAt: true } });
    if (segment?.closedAt) throw new UserError("blockClosedCreate");
  }
  const dueDate = parseDueDate(formData.get("dueDate"));
  const partidaId = randomUUID();
  await prisma.$transaction(async (tx) => {
    if (segmentId) {
      const inserted = await tx.$executeRaw`
        INSERT INTO "Partida" ("id", "projectId", "name", "segmentId", "dueDate")
        SELECT ${partidaId}, ${projectId}, ${name}, ${segmentId}, ${dueDateIso(dueDate)}::date
        WHERE NOT EXISTS (
          SELECT 1 FROM "Segment" s WHERE s."id" = ${segmentId} AND s."closedAt" IS NOT NULL
        )`;
      if (inserted === 0) throw new UserError("blockClosedCreate");
    } else {
      await tx.partida.create({ data: { id: partidaId, projectId, name, segmentId, dueDate } });
    }
    if (dueDate) {
      await writeDueDateAudit(tx, { companyId: user.companyId, actorId: user.id, partida: { id: partidaId, name, projectId }, from: null, to: dueDate });
    }
  });
  await notifyEvent({
    key: "partida.created",
    companyId: user.companyId,
    actorId: user.id,
    includeActor: true,
    projectId,
    ...messageFields("partida.created", { name }),
    link: `/app/partidas/${partidaId}`,
  });
  revalidatePath(`/app/projects/${projectId}`);
  // "layout": the Pendientes count lives in the shared /app layout.
  revalidatePath("/app", "layout");
}

export async function createSegment(formData: FormData) {
  const user = await requireSession();
  const projectId = String(formData.get("projectId"));
  await requireProjectStructureAccess(user, projectId);
  const label = parseSegment(formData.get("name"));
  // resolveSegment reuses a matching block case-insensitively rather than
  // duplicating it, and reports `created` from the create path itself — of two
  // concurrent creators exactly one sees created: true, so block.created fires
  // once per actually-created block (never for a reuse, never twice).
  const { id: segmentId, created } = await resolveSegment(projectId, label);
  if (label && segmentId && created) {
    await notifyEvent({
      key: "block.created",
      companyId: user.companyId,
      actorId: user.id,
      includeActor: true,
      projectId,
      ...messageFields("block.created", { name: label }),
      link: `/app/projects/${projectId}`,
    });
  }
  revalidatePath(`/app/projects/${projectId}`);
  revalidatePath("/app");
  revalidatePath("/app/obras");
}

// Permanent bloque delete (R3.3). Same policy family as purgeProject/purgePartida:
// ADMIN-only, empty-only (no partidas incl. recycled, no documents, no cambios links),
// audited, and notified as delete.permanent.
export async function deleteSegment(formData: FormData) {
  const { id: actorId, companyId, role } = await requireSession();
  if (role !== Role.ADMIN) throw new Error("Forbidden");

  const segmentId = String(formData.get("segmentId"));

  const segment = await prisma.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<
      Array<{ id: string; name: string; projectId: string }>
    >`SELECT s."id", s."name", s."projectId"
      FROM "Segment" s
      JOIN "Project" p ON p."id" = s."projectId"
      WHERE s."id" = ${segmentId} AND p."companyId" = ${companyId}
      FOR UPDATE OF s`;
    if (!locked) throw new Error("Forbidden");

    const [partidas, documents, crLinks] = await Promise.all([
      tx.partida.count({ where: { segmentId: locked.id } }), // includes soft-deleted — history must move first
      tx.document.count({ where: { segmentId: locked.id } }),
      tx.changeRequestSegment.count({ where: { segmentId: locked.id } }),
    ]);
    if (partidas > 0 || documents > 0 || crLinks > 0) {
      throw new UserError("cannotDeleteBlock");
    }

    await tx.segment.delete({ where: { id: locked.id } });
    await writeAudit(tx, {
      companyId,
      actorId,
      action: "segment.purge",
      targetType: "Segment",
      targetId: locked.id,
      summary: `Bloque borrado definitivamente: ${locked.name}`,
      metadata: { projectId: locked.projectId },
    });
    return locked;
  });

  const [staff, assignments, actor] = await Promise.all([
    prisma.user.findMany({ where: { companyId, role: { in: [Role.ADMIN, Role.MANAGER] }, disabledAt: null }, select: { id: true } }),
    prisma.projectAssignment.findMany({ where: { projectId: segment.projectId }, select: { userId: true } }),
    prisma.user.findFirst({ where: { id: actorId }, select: { name: true } }),
  ]);
  const recipientIds = [...new Set([...staff.map((u) => u.id), ...assignments.map((a) => a.userId)])].filter((uid) => uid !== actorId);

  await createNotifications(recipientIds.map((userId) => ({
    companyId,
    userId,
    type: "delete.permanent",
    ...messageFields("delete.segment", { name: segment.name, actor: actor?.name ?? null }),
  })));
  revalidatePath(`/app/projects/${segment.projectId}`);
  revalidatePath("/app");
}

// Soft delete: archive an obra. Its partidas and immutable registros are
// preserved (never destroyed) — the obra is just hidden from the dashboard.
export async function archiveProject(formData: FormData) {
  // Archiving hides an entire obra from the whole company — ADMIN-only, matching
  // the "only admin deletes" policy (purgeProject is also ADMIN-only).
  const { id: actorId, companyId, role } = await requireAdmin();
  if (role !== Role.ADMIN) throw new Error("Forbidden");
  const id = String(formData.get("projectId"));
  const project = await prisma.project.findFirst({ where: { id, companyId }, select: { id: true, name: true } });
  if (!project) throw new Error("Forbidden");
  await prisma.$transaction(async (tx) => {
    const res = await tx.project.updateMany({
      where: { id, companyId, archivedAt: null },
      data: { archivedAt: new Date() },
    });
    if (res.count === 0) return;
    await writeAudit(tx, {
      companyId,
      actorId,
      action: "project.archived",
      targetType: "Project",
      targetId: id,
      summary: `Obra archivada: ${project.name}`,
    });
  });
  // "layout": the Pendientes count lives in the shared /app layout.
  revalidatePath("/app", "layout");
  revalidatePath(`/app/projects/${id}`);
}

export async function restoreProject(formData: FormData) {
  const { id: actorId, companyId, role } = await requireAdmin();
  if (role !== Role.ADMIN) throw new Error("Forbidden");
  const id = String(formData.get("projectId"));
  const project = await prisma.project.findFirst({ where: { id, companyId }, select: { id: true, name: true } });
  if (!project) throw new Error("Forbidden");
  await prisma.$transaction(async (tx) => {
    const res = await tx.project.updateMany({
      where: { id, companyId, archivedAt: { not: null } },
      data: { archivedAt: null },
    });
    if (res.count === 0) return;
    await writeAudit(tx, {
      companyId,
      actorId,
      action: "project.restored",
      targetType: "Project",
      targetId: id,
      summary: `Obra restaurada: ${project.name}`,
    });
  });
  // "layout": the Pendientes count lives in the shared /app layout.
  revalidatePath("/app", "layout");
  revalidatePath(`/app/projects/${id}`);
}

export async function updateProjectCover(formData: FormData) {
  // ADMIN-only, like archiveProject/restoreProject: the cover is the obra's face for the whole company.
  const { id: actorId, companyId, role } = await requireAdmin();
  if (role !== Role.ADMIN) throw new Error("Forbidden");
  const id = String(formData.get("projectId"));
  const project = await prisma.project.findFirst({ where: { id, companyId } });
  if (!project) throw new Error("Forbidden");
  const cover = formData.get("cover");
  if (!(cover instanceof File) || cover.size === 0) throw new UserError("selectImage");
  const coverImageKey = await uploadBrandedImage(cover, storage);
  const previousKey = await prisma.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<Array<{ coverImageKey: string | null }>>`
      SELECT "coverImageKey" FROM "Project" WHERE "id" = ${id} AND "companyId" = ${companyId} FOR UPDATE`;
    if (!locked) throw new Error("Forbidden");
    await tx.project.update({ where: { id }, data: { coverImageKey } });
    await writeAudit(tx, {
      companyId,
      actorId,
      action: "project.cover_updated",
      targetType: "Project",
      targetId: id,
      summary: `Portada de obra actualizada: ${project.name}`,
    });
    return locked.coverImageKey;
  });
  if (previousKey && previousKey !== coverImageKey) await removeReplacedObject(previousKey, "updateProjectCover");
  revalidatePath("/app");
  revalidatePath("/app/obras");
  revalidatePath(`/app/projects/${id}`);
}

export async function purgeProject(formData: FormData) {
  const { id: actorId, companyId, role } = await requireSession();
  if (role !== Role.ADMIN) throw new Error("Forbidden");

  const id = String(formData.get("projectId"));

  const { projectName, assignedUserIds, coverImageKey } = await prisma.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<
      Array<{ id: string; name: string; archivedAt: Date | null; coverImageKey: string | null }>
    >`SELECT "id", "name", "archivedAt", "coverImageKey" FROM "Project" WHERE "id" = ${id} AND "companyId" = ${companyId} FOR UPDATE`;
    if (!locked) throw new Error("Forbidden");
    if (!locked.archivedAt) throw new UserError("archiveBeforePurge");

    const imported = await tx.partida.findMany({
      where: { projectId: id, budgetImportId: { not: null } },
      select: { id: true },
    });
    const importedIds = imported.map((row) => row.id);
    const [importedRecords, importedSignatures, importedRequests, partidas, changes, documents, informes, presupuestos] = await Promise.all([
      importedIds.length === 0 ? Promise.resolve(0) : tx.registro.count({ where: { partidaId: { in: importedIds } } }),
      importedIds.length === 0 ? Promise.resolve(0) : tx.signature.count({ where: { partidaId: { in: importedIds } } }),
      importedIds.length === 0 ? Promise.resolve(0) : tx.changeRequestPartida.count({ where: { partidaId: { in: importedIds } } }),
      tx.partida.count({ where: { projectId: id } }),
      tx.changeRequest.count({ where: { projectId: id } }),
      tx.document.count({ where: { projectId: id } }),
      tx.informe.count({ where: { projectId: id } }),
      tx.document.count({ where: { projectId: id, kind: "PRESUPUESTO" } }),
    ]);
    const otherPartidas = partidas - importedIds.length;
    const otherDocuments = documents - presupuestos;
    if (
      importedRecords > 0 || importedSignatures > 0 || importedRequests > 0
      || otherPartidas > 0 || changes > 0 || otherDocuments > 0 || informes > 0
    ) {
      throw new UserError("cannotPurgeObra");
    }
    if (importedIds.length > 0) await tx.partida.deleteMany({ where: { id: { in: importedIds } } });
    await tx.budgetImport.deleteMany({ where: { projectId: id } });
    await tx.document.deleteMany({ where: { projectId: id, kind: "PRESUPUESTO" } });

    // Snapshot assignments inside the transaction before the cascading project delete removes them.
    const assignments = await tx.projectAssignment.findMany({ where: { projectId: id }, select: { userId: true } });

    await tx.location.deleteMany({ where: { projectId: id } });
    await tx.segment.deleteMany({ where: { projectId: id } });
    await tx.project.delete({ where: { id } });
    await writeAudit(tx, {
      companyId,
      actorId,
      action: "project.purge",
      targetType: "Project",
      targetId: id,
      summary: `Obra borrada definitivamente: ${locked.name}`,
    });
    return {
      projectName: locked.name,
      assignedUserIds: assignments.map((a) => a.userId),
      coverImageKey: locked.coverImageKey,
    };
  });
  await removeReplacedObject(coverImageKey, "purgeProject");

  const [staff, actor] = await Promise.all([
    prisma.user.findMany({ where: { companyId, role: { in: [Role.ADMIN, Role.MANAGER] }, disabledAt: null }, select: { id: true } }),
    prisma.user.findFirst({ where: { id: actorId }, select: { name: true } }),
  ]);
  const recipientIds = [...new Set([...staff.map((u) => u.id), ...assignedUserIds])].filter((uid) => uid !== actorId);

  revalidatePath("/app");
  revalidatePath("/app/obras");
  await createNotifications(recipientIds.map((userId) => ({
    companyId,
    userId,
    type: "delete.permanent",
    ...messageFields("delete.project", { name: projectName, actor: actor?.name ?? null }),
  })));
  redirect("/app/obras");
}

export async function createUser(formData: FormData) {
  // Minting users (incl. ADMINs) is ADMIN-only — stricter than other admin actions.
  const { id: actorId, companyId, role } = await requireSession();
  if (role !== Role.ADMIN) throw new Error("Forbidden");

  // Tenant admins may only assign tenant roles — NEVER the platform SUPERADMIN
  // (which is created out-of-band via scripts/create-admin.ts).
  const ASSIGNABLE_ROLES: Role[] = [Role.ADMIN, Role.MANAGER, Role.SUPERVISOR, Role.RESIDENT];
  const submitted = String(formData.get("role"));
  if (!ASSIGNABLE_ROLES.includes(submitted as Role)) throw new UserError("roleInvalid");

  const email = parseEmail(formData.get("email"));
  const name = String(formData.get("name") ?? "")
    .replace(/\p{Cf}/gu, "")
    .replace(/[\p{Cc}\s]+/gu, " ")
    .trim();
  if (!name) throw new UserError("nameRequired");
  if (name.length > 120) throw new UserError("userNameTooLong");

  // Inactive user: no password, not verified. They activate via the emailed link.
  let raw: string;
  try {
    raw = await prisma.$transaction(async (tx) => {
      const existing = await tx.user.findFirst({
        where: { email: { equals: email, mode: "insensitive" } },
        select: { id: true, companyId: true },
      });
      // One vague answer for any collision, so no other company's account is confirmed.
      if (existing) throw new UserError("emailUnavailable");
      const created = await tx.user.create({
        data: { email, name, role: submitted as Role, companyId },
      });
      const token = await createActivationToken(created.id, new Date(), tx);
      await writeAudit(tx, {
        companyId,
        actorId,
        action: "user.created",
        targetType: "User",
        targetId: created.id,
        summary: `Usuario creado: ${created.name} (${created.email})`,
        metadata: { role: created.role },
      });
      return token;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw new UserError("emailUnavailable");
    }
    throw e;
  }

  await mailer.send(accountActivationEmail(email, name, activationUrl(raw)));
  revalidatePath("/app/admin");
}

export async function resendInvite(formData: FormData) {
  const { id: actorId, companyId, role } = await requireSession();
  if (role !== Role.ADMIN) throw new Error("Forbidden");

  const userId = String(formData.get("userId"));
  const target = await prisma.user.findFirst({ where: { id: userId, companyId } });
  if (!target || target.role === Role.SUPERADMIN || target.disabledAt) throw new Error("Forbidden");
  if (target.emailVerifiedAt) throw new UserError("alreadyActivated"); // only pending users

  const raw = await prisma.$transaction(async (tx) => {
    const token = await createActivationToken(target.id, new Date(), tx);
    await writeAudit(tx, {
      companyId,
      actorId,
      action: "user.invite_resent",
      targetType: "User",
      targetId: target.id,
      summary: `Invitación reenviada a ${target.email}`,
    });
    return token;
  });
  await mailer.send(accountActivationEmail(target.email, target.name, activationUrl(raw)));
  revalidatePath("/app/admin");
}

/**
 * Send a company member a single-use password-reset link (2h TTL).
 * ADMIN-only. Tenant-scoped: cannot reset users from another company.
 * Unactivated, disabled, or SUPERADMIN targets are refused. No credential is generated or emailed.
 */
export async function resetUserPassword(formData: FormData) {
  const { id: actorId, companyId, role } = await requireSession();
  if (role !== Role.ADMIN) throw new Error("Forbidden");

  const userId = String(formData.get("userId"));

  const target = await prisma.user.findFirst({ where: { id: userId, companyId } });
  if (!target || !target.emailVerifiedAt || target.role === Role.SUPERADMIN || target.disabledAt) {
    throw new Error("Forbidden");
  }

  const raw = await prisma.$transaction(async (tx) => {
    const token = await createToken(target.id, TokenPurpose.PASSWORD_RESET, new Date(), tx);
    await writeAudit(tx, {
      companyId,
      actorId,
      action: "user.password_reset",
      targetType: "User",
      targetId: userId,
      summary: `Enlace de restablecimiento enviado a ${target.email}`,
    });
    return token;
  });

  await sendBestEffort(passwordResetLinkEmail(target.email, target.name, resetUrl(raw)));

  (await cookies()).set(RESET_SENT_COOKIE, "1", {
    httpOnly: true,
    sameSite: "lax",
    path: "/app/admin",
    maxAge: 30,
  });

  redirect("/app/admin");
}

/**
 * Archive a company member (R3 WS2/User archival). Reuses `disabledAt` — the
 * fresh-session gate already revokes their access (requireFreshSession throws
 * for disabledAt users). ADMIN-only, company-scoped: a non-existent user,
 * a user in another company, and a SUPERADMIN target (which non-SUPERADMINs
 * may never touch) all fail the same generic way so none leak which case
 * applies. Self-archive is blocked. Historical registros/signatures/audit rows
 * are untouched — only the ProjectAssignment rows (membership, not history)
 * are removed, after their {projectId, role} is captured for the audit trail.
 * Idempotent: archiving an already-archived user is a stable no-op.
 */
export async function archiveUser(formData: FormData) {
  const actor = await requireFreshSession();
  if (actor.role !== Role.ADMIN) throw new Error("Forbidden");

  const userId = String(formData.get("userId"));
  if (userId === actor.id) throw new UserError("cannotArchiveSelf");

  const target = await prisma.user.findFirst({ where: { id: userId, companyId: actor.companyId } });
  if (!target || target.role === Role.SUPERADMIN) throw new Error("Forbidden");

  if (target.disabledAt) { revalidatePath("/app/admin"); return; } // idempotent fast path

  // Atomic guarded flip: the updateMany WHERE re-checks disabledAt under the
  // row lock, so of two concurrent archives exactly one proceeds (count 1) —
  // the loser bails before touching assignments, audit, or notifications.
  // Assignments are read and deleted inside the same transaction as the audit
  // write, so the captured {projectId, role} list is an exact snapshot of what
  // was removed (no race with a concurrent assignment change).
  const assignments = await prisma.$transaction(async (tx) => {
    const res = await tx.user.updateMany({
      where: { id: target.id, companyId: actor.companyId, disabledAt: null },
      // sessionVersion bump revokes the archived member's open sessions.
      data: { disabledAt: new Date(), sessionVersion: { increment: 1 } },
    });
    if (res.count === 0) return null;
    const removed = await tx.projectAssignment.findMany({
      where: { userId: target.id },
      select: { projectId: true, role: true, project: { select: { name: true } } },
    });
    await tx.projectAssignment.deleteMany({ where: { userId: target.id } });
    await writeAudit(tx, {
      companyId: actor.companyId,
      actorId: actor.id,
      action: "user.archived",
      targetType: "User",
      targetId: target.id,
      summary: `Usuario archivado: ${target.name}`,
      metadata: { targetUserId: target.id, assignments: removed.map((a) => ({ projectId: a.projectId, role: a.role })) },
    });
    return removed;
  });
  if (assignments === null) { revalidatePath("/app/admin"); return; } // lost the race: already archived

  // One notification per removed project assignment (WS2B): different projects
  // may notify the same recipient — that is correct, each references a
  // different project's stakeholders.
  for (const a of assignments) {
    await notifyEvent({
      key: "user.archived",
      companyId: actor.companyId,
      actorId: actor.id,
      projectId: a.projectId,
      ...messageFields("user.archived", { name: target.name, role: a.role, project: a.project.name, actor: actor.name }),
      link: `/app/projects/${a.projectId}`,
    });
  }

  revalidatePath("/app/admin");
}

/**
 * Restore an archived member: clears `disabledAt` only. Assignments removed by
 * archiveUser are NEVER restored — the admin must re-assign explicitly.
 */
export async function restoreUser(formData: FormData) {
  const actor = await requireFreshSession();
  if (actor.role !== Role.ADMIN) throw new Error("Forbidden");

  const userId = String(formData.get("userId"));
  const target = await prisma.user.findFirst({ where: { id: userId, companyId: actor.companyId } });
  if (!target || target.role === Role.SUPERADMIN) throw new Error("Forbidden");

  if (!target.disabledAt) { revalidatePath("/app/admin"); return; } // idempotent fast path

  await prisma.$transaction(async (tx) => {
    // Atomic guarded flip (see archiveUser): only the invocation that actually
    // clears disabledAt writes the audit row.
    const res = await tx.user.updateMany({
      where: { id: target.id, companyId: actor.companyId, disabledAt: { not: null } },
      data: { disabledAt: null },
    });
    if (res.count === 0) return;
    await writeAudit(tx, {
      companyId: actor.companyId,
      actorId: actor.id,
      action: "user.restored",
      targetType: "User",
      targetId: target.id,
      summary: `Usuario restaurado: ${target.name}`,
    });
  });

  revalidatePath("/app/admin");
}

/**
 * Change a company member's email address. ADMIN-only, same company.
 * Keeps `emailVerifiedAt` unchanged so active members can keep signing in and
 * unactivated members stay pending; the admin vouches for the new address.
 *
 * Takeover guards: an admin can't move another admin's address (email change
 * plus a reset link would hand over that admin's account and firma), the
 * member's open sessions are revoked, and an activated member is told at the
 * old address.
 */
export async function updateUserEmail(formData: FormData) {
  const actor = await requireFreshSession();
  if (actor.role !== Role.ADMIN) throw new Error("Forbidden");

  const userId = String(formData.get("userId") ?? "");
  const target = await prisma.user.findFirst({ where: { id: userId, companyId: actor.companyId } });
  if (!target || target.role === Role.SUPERADMIN || target.disabledAt) throw new Error("Forbidden");
  const isSelf = target.id === actor.id;
  if (target.role === Role.ADMIN && !isSelf) throw new UserError("cannotChangeAdminEmail");

  const email = parseEmail(formData.get("email"));
  if (email === target.email) {
    revalidatePath("/app/admin");
    return;
  }

  let notice: { oldEmail: string; name: string } | null = null;
  try {
    notice = await prisma.$transaction(async (tx) => {
      // Lock the row so a concurrent activation or second email change can't
      // leave the notice and audit pointing at a stale address or state.
      const [locked] = await tx.$queryRaw<
        { email: string; name: string; role: Role; disabledAt: Date | null; emailVerifiedAt: Date | null }[]
      >`SELECT "email", "name", "role", "disabledAt", "emailVerifiedAt" FROM "User" WHERE "id" = ${target.id} FOR UPDATE`;
      if (!locked || locked.role === Role.SUPERADMIN || locked.disabledAt) throw new Error("Forbidden");
      if (locked.role === Role.ADMIN && !isSelf) throw new UserError("cannotChangeAdminEmail");
      if (locked.email === email) return null;

      const existing = await tx.user.findFirst({
        where: {
          id: { not: target.id },
          email: { equals: email, mode: "insensitive" },
        },
        select: { id: true, companyId: true },
      });
      // One vague answer for any collision, so no other company's account is confirmed.
      if (existing) throw new UserError("emailUnavailable");

      await tx.user.update({
        where: { id: target.id },
        // Another person's sessions end; the admin's own session stays.
        data: isSelf ? { email } : { email, sessionVersion: { increment: 1 } },
      });
      await tx.verificationToken.updateMany({
        where: { userId: target.id, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      await writeAudit(tx, {
        companyId: actor.companyId,
        actorId: actor.id,
        action: "user.email_changed",
        targetType: "User",
        targetId: target.id,
        summary: `Correo cambiado: ${locked.email} → ${email}`,
        metadata: { oldEmail: locked.email, newEmail: email },
      });
      return locked.emailVerifiedAt ? { oldEmail: locked.email, name: locked.name } : null;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw new UserError("emailUnavailable");
    }
    throw e;
  }

  if (notice) {
    await sendBestEffort(emailChangedNoticeEmail(notice.oldEmail, notice.name, email, { sessionsRevoked: !isSelf }));
  }

  revalidatePath("/app/admin");
  revalidatePath("/app/settings");
}

export async function createProjectForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("createProject", () => createProject(formData));
}

export async function updateProjectCoverForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("updateProjectCover", () => updateProjectCover(formData));
}

// The side-sheet create forms: a closed bloque (or any other refusal) comes
// back as a sentence shown in the sheet, not a throw that replaces the page.
export async function createPartidaForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("createPartida", () => createPartida(formData));
}

export async function createSegmentForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("createSegment", () => createSegment(formData));
}

export async function archiveProjectForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("archiveProject", () => archiveProject(formData));
}

export async function restoreProjectForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("restoreProject", () => restoreProject(formData));
}

export async function purgeProjectForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("purgeProject", () => purgeProject(formData));
}

export async function deleteSegmentForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("deleteSegment", () => deleteSegment(formData));
}

export async function resendInviteForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("resendInvite", () => resendInvite(formData));
}

export async function resetUserPasswordForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("resetUserPassword", () => resetUserPassword(formData));
}

export async function archiveUserForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("archiveUser", () => archiveUser(formData));
}

export async function restoreUserForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("restoreUser", () => restoreUser(formData));
}

export async function updateUserEmailForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("updateUserEmail", () => updateUserEmail(formData));
}
