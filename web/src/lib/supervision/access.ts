import type { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { projectAccessWhere, type SessionUser } from "@/lib/authz/projects";
import { UserError } from "@/lib/errors/user-error";
import { SUPERVISION_CREATE_ROLES } from "./limits";

export type SupervisionActor = SessionUser & { name: string; role: Role };

/**
 * Same door as a registro: `projectAccessWhere`. An admin can write a registro
 * on an archived obra, so an admin can start a supervision there too. A
 * supervisor or superadmin only reaches an obra they are assigned to, and
 * archiving already hides it from them. A resident who can see the obra is
 * still refused here.
 */
export async function loadCreatableProject(user: SessionUser, projectId: string) {
  if (!SUPERVISION_CREATE_ROLES.includes(user.role)) throw new UserError("unauthorized");
  const project = await prisma.project.findFirst({
    where: { id: projectId, ...projectAccessWhere(user) },
    select: { id: true, companyId: true, name: true, archivedAt: true },
  });
  if (!project) throw new UserError("unauthorized");
  return project;
}

export async function loadVisibleProject(user: SessionUser, projectId: string) {
  const project = await prisma.project.findFirst({
    where: { id: projectId, ...projectAccessWhere(user) },
    select: { id: true, companyId: true, name: true },
  });
  if (!project) return null;
  return project;
}

export async function authorSignature(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, role: true, signatureKey: true },
  });
  if (!user) throw new UserError("unauthorized");
  return user;
}
