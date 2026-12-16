"use server";
import { messageFields } from "@/lib/notifications/messages";
import { prisma } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { Role } from "@prisma/client";
import { writeAudit } from "@/lib/audit/log";
import { requireFreshSession } from "@/lib/auth/session";
import { createNotifications } from "@/lib/notifications/create";
import { UserError } from "@/lib/errors/user-error";
import { formResult, type FormError } from "@/lib/errors/form-result";

async function requireSession() {
  const user = await requireFreshSession();
  return { id: user.id, companyId: user.companyId, role: user.role };
}

async function ownedPartida(partidaId: string, companyId: string) {
  const p = await prisma.partida.findFirst({
    where: { id: partidaId, project: { companyId } },
    select: { id: true, projectId: true, name: true },
  });
  if (!p) throw new Error("Forbidden");
  return p;
}

export async function deletePartida(formData: FormData) {
  const { id: uid, companyId, role } = await requireSession();
  const p = await ownedPartida(String(formData.get("partidaId")), companyId);
  if (role !== Role.ADMIN) throw new Error("Forbidden");
  const deletedAt = new Date();
  await prisma.$transaction(async (tx) => {
    const res = await tx.partida.updateMany({
      where: { id: p.id, deletedAt: null },
      data: { deletedAt, deletedById: uid },
    });
    if (res.count === 0) return;
    await writeAudit(tx, {
      companyId,
      actorId: uid,
      action: "partida.delete",
      targetType: "Partida",
      targetId: p.id,
      summary: `Partida enviada a reciclaje: ${p.name}`,
      metadata: { projectId: p.projectId, deletedAt: deletedAt.toISOString() },
    });
  });
  revalidatePath(`/app/projects/${p.projectId}`);
  revalidatePath(`/app/partidas/${p.id}`);
  // "layout": the Pendientes count lives in the shared /app layout.
  revalidatePath("/app", "layout");
}

export async function restorePartida(formData: FormData) {
  const { id: uid, companyId, role } = await requireSession();
  const p = await ownedPartida(String(formData.get("partidaId")), companyId);
  if (role !== Role.ADMIN) throw new Error("Forbidden");
  await prisma.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<
      Array<{ id: string; deletedAt: Date | null; completedAt: Date | null; segmentId: string | null }>
    >`SELECT "id", "deletedAt", "completedAt", "segmentId" FROM "Partida" WHERE "id" = ${p.id} FOR UPDATE`;
    if (!locked || !locked.deletedAt) return;

    if (locked.segmentId && !locked.completedAt) {
      const [seg] = await tx.$queryRaw<
        Array<{ closedAt: Date | null }>
      >`SELECT "closedAt" FROM "Segment" WHERE "id" = ${locked.segmentId} FOR UPDATE`;
      if (seg?.closedAt) throw new UserError("blockClosedRestore");
    }

    const res = await tx.partida.updateMany({
      where: { id: p.id, deletedAt: { not: null } },
      data: { deletedAt: null, deletedById: null },
    });
    if (res.count === 0) return;
    await writeAudit(tx, {
      companyId,
      actorId: uid,
      action: "partida.restore",
      targetType: "Partida",
      targetId: p.id,
      summary: `Partida restaurada: ${p.name}`,
      metadata: { projectId: p.projectId },
    });
  });
  revalidatePath(`/app/projects/${p.projectId}`);
  revalidatePath(`/app/partidas/${p.id}`);
  // "layout": the Pendientes count lives in the shared /app layout.
  revalidatePath("/app", "layout");
}

export async function purgePartida(formData: FormData) {
  const { id: uid, role, companyId } = await requireSession();
  if (role !== Role.ADMIN) throw new Error("Forbidden");
  const partidaId = String(formData.get("partidaId"));

  const purged = await prisma.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<
      Array<{ id: string; projectId: string; name: string }>
    >`SELECT pt."id", pt."projectId", pt."name"
      FROM "Partida" pt
      JOIN "Project" pr ON pr."id" = pt."projectId"
      WHERE pt."id" = ${partidaId} AND pr."companyId" = ${companyId}
      FOR UPDATE OF pt`;
    if (!locked) throw new Error("Forbidden");

    const records = await tx.registro.count({ where: { partidaId: locked.id } });
    if (records > 0) throw new UserError("cannotPurgePartida");

    await tx.changeRequestPartida.deleteMany({ where: { partidaId: locked.id } });
    await tx.partida.delete({ where: { id: locked.id } });
    await writeAudit(tx, {
      companyId,
      actorId: uid,
      action: "partida.purge",
      targetType: "Partida",
      targetId: locked.id,
      summary: `Partida borrada definitivamente: ${locked.name}`,
      metadata: { projectId: locked.projectId },
    });
    return locked;
  });

  const [staff, assignments, actor] = await Promise.all([
    prisma.user.findMany({ where: { companyId, role: { in: [Role.ADMIN, Role.MANAGER] }, disabledAt: null }, select: { id: true } }),
    prisma.projectAssignment.findMany({ where: { projectId: purged.projectId }, select: { userId: true } }),
    prisma.user.findFirst({ where: { id: uid }, select: { name: true } }),
  ]);
  const recipientIds = [...new Set([...staff.map((u) => u.id), ...assignments.map((a) => a.userId)])].filter((rid) => rid !== uid);

  revalidatePath(`/app/projects/${purged.projectId}`);
  revalidatePath(`/app/partidas/${purged.id}`);
  revalidatePath("/app");
  revalidatePath("/app/obras");
  await createNotifications(recipientIds.map((userId) => ({
    companyId,
    userId,
    type: "delete.permanent",
    eventKey: "partida.deleted",
    projectId: purged.projectId,
    ...messageFields("delete.partida", { name: purged.name, actor: actor?.name ?? null }),
  })));
}

export async function deletePartidaForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("deletePartida", () => deletePartida(formData));
}

export async function restorePartidaForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("restorePartida", () => restorePartida(formData));
}

export async function purgePartidaForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("purgePartida", () => purgePartida(formData));
}
