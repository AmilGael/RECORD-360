"use server";
import { prisma } from "@/lib/db";
import { Role } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { requireFreshSession } from "@/lib/auth/session";
import { writeAudit } from "@/lib/audit/log";
import { UserError } from "@/lib/errors/user-error";
import { formResult, type FormError } from "@/lib/errors/form-result";
import { getDict } from "@/i18n/server";

const ASSIGNABLE_ROLES: Role[] = [Role.SUPERVISOR, Role.RESIDENT];

async function requireManager() {
  const user = await requireFreshSession();
  if (user.role !== Role.ADMIN && user.role !== Role.MANAGER) throw new Error("Forbidden");
  return { id: user.id, companyId: user.companyId, role: user.role };
}

function parseAssignableRole(raw: FormDataEntryValue | null) {
  const role = String(raw ?? "") as Role;
  if (!ASSIGNABLE_ROLES.includes(role)) throw new UserError("roleInvalid");
  return role;
}

export async function assignProjectUser(formData: FormData) {
  const user = await requireManager();
  const projectId = String(formData.get("projectId"));
  const userId = String(formData.get("userId"));

  const [project, assignee] = await Promise.all([
    prisma.project.findFirst({ where: { id: projectId, companyId: user.companyId }, select: { id: true } }),
    prisma.user.findFirst({ where: { id: userId, companyId: user.companyId, disabledAt: null }, select: { id: true, role: true, name: true } }),
  ]);
  if (!project || !assignee) throw new Error("Forbidden");
  if (!ASSIGNABLE_ROLES.includes(assignee.role)) throw new UserError("roleInvalid");
  // The form no longer asks for a role. A posted role still has to match the member.
  const rawRole = formData.get("role");
  const role = rawRole == null || String(rawRole) === "" ? assignee.role : parseAssignableRole(rawRole);
  if (assignee.role !== role) {
    const { t } = await getDict();
    const label = (r: Role) => (r in t.admin.roles ? t.admin.roles[r as keyof typeof t.admin.roles] : r);
    throw new UserError("assignmentRoleMismatch", {
      name: assignee.name,
      role: label(assignee.role),
      submitted: label(role),
    });
  }

  await prisma.$transaction(async (tx) => {
    await tx.projectAssignment.upsert({
      where: { projectId_userId: { projectId, userId } },
      create: { projectId, userId, role },
      update: { role },
    });
    await writeAudit(tx, {
      companyId: user.companyId,
      actorId: user.id,
      action: "project.assignment_added",
      targetType: "Project",
      targetId: projectId,
      summary: `Usuario asignado a obra: ${assignee.name} (${role})`,
      metadata: { userId, role },
    });
  });
  revalidatePath(`/app/projects/${projectId}`);
  revalidatePath("/app");
  revalidatePath("/app/obras");
}

export async function assignProjectUserForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("assignProjectUser", () => assignProjectUser(formData));
}

export async function removeProjectAssignment(formData: FormData) {
  const user = await requireManager();
  const assignmentId = String(formData.get("assignmentId"));
  const assignment = await prisma.projectAssignment.findFirst({
    where: { id: assignmentId, project: { companyId: user.companyId } },
    select: { id: true, projectId: true, userId: true, role: true, user: { select: { name: true } } },
  });
  if (!assignment) throw new Error("Forbidden");

  await prisma.$transaction(async (tx) => {
    const res = await tx.projectAssignment.deleteMany({ where: { id: assignment.id } });
    if (res.count === 0) return;
    await writeAudit(tx, {
      companyId: user.companyId,
      actorId: user.id,
      action: "project.assignment_removed",
      targetType: "Project",
      targetId: assignment.projectId,
      summary: `Asignación eliminada de obra: ${assignment.user.name} (${assignment.role})`,
      metadata: { userId: assignment.userId, role: assignment.role },
    });
  });
  revalidatePath(`/app/projects/${assignment.projectId}`);
  revalidatePath("/app");
  revalidatePath("/app/obras");
}

export async function removeProjectAssignmentForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("removeProjectAssignment", () => removeProjectAssignment(formData));
}
