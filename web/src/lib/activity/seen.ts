import { prisma } from "@/lib/db";
import { canAccessProject, projectAccessWhere, type SessionUser } from "@/lib/authz/projects";

/**
 * Record that `userId` has visited `projectId` right now.
 * Callers on already-authorized layouts (`loadProject`, `loadPartida`) pass
 * `skipAccessCheck: true` to avoid a redundant round trip; untrusted callers
 * verify `canAccessProject` first so a user cannot probe or pollute rows for
 * inaccessible sites.
 *
 * Best-effort: swallows unexpected DB errors during page renders so a seen
 * marker can never break viewing a site.
 */
export async function touchProjectSeen(
  user: SessionUser,
  projectId: string,
  options?: { skipAccessCheck?: boolean; now?: Date },
): Promise<boolean> {
  try {
    if (!options?.skipAccessCheck) {
      const allowed = await canAccessProject(user, projectId);
      if (!allowed) return false;
    }
    const seenAt = options?.now ?? new Date();
    await prisma.projectSeen.upsert({
      where: { userId_projectId: { userId: user.id, projectId } },
      create: { userId: user.id, projectId, seenAt },
      update: { seenAt },
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Mark all of the user's accessible active sites seen up to `now`.
 * Scoped strictly via `projectAccessWhere` + `archivedAt: null`.
 */
export async function markAllAccessibleProjectsSeen(
  user: SessionUser,
  now: Date = new Date(),
): Promise<number> {
  const projects = await prisma.project.findMany({
    where: { ...projectAccessWhere(user), archivedAt: null },
    select: { id: true },
  });
  if (projects.length === 0) return 0;

  await prisma.$transaction(
    projects.map((p) =>
      prisma.projectSeen.upsert({
        where: { userId_projectId: { userId: user.id, projectId: p.id } },
        create: { userId: user.id, projectId: p.id, seenAt: now },
        update: { seenAt: now },
      }),
    ),
  );
  return projects.length;
}
