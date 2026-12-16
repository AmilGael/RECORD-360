import { prisma } from "@/lib/db";
import { projectAccessWhere, type SessionUser } from "@/lib/authz/projects";

/**
 * Record that `user.id` has visited an active accessible `projectId` right now.
 *
 * Security & correctness:
 * - Always re-verifies access via `projectAccessWhere(user)` AND requires
 *   `archivedAt: null` so archived or inaccessible sites are always a no-op
 *   (even for ADMIN/MANAGER).
 * - NEVER call this during Server Component render (layouts or pages): Next.js
 *   `<Link>` prefetching renders target layouts in the background and would
 *   silently mark unvisited sites as seen. Record visits only from a browser
 *   mount effect via `<MarkSiteSeen />` -> `POST /api/projects/[id]/seen`.
 * - Best-effort: swallows unexpected DB errors so a seen marker can never
 *   disrupt reading a site.
 */
export async function touchProjectSeen(
  user: SessionUser,
  projectId: string,
  options?: { now?: Date },
): Promise<boolean> {
  const id = projectId.trim();
  if (!id) return false;
  try {
    const project = await prisma.project.findFirst({
      where: { id, ...projectAccessWhere(user), archivedAt: null },
      select: { id: true },
    });
    if (!project) return false;
    const seenAt = options?.now ?? new Date();
    await prisma.projectSeen.upsert({
      where: { userId_projectId: { userId: user.id, projectId: project.id } },
      create: { userId: user.id, projectId: project.id, seenAt },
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
