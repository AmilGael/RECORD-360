import { prisma } from "@/lib/db";
import type { SessionUser } from "@/lib/authz/projects";
import { loadVisibleProject } from "./access";

/**
 * Marks a supervision read for this user, once. The list never calls this.
 * A second call leaves the original readAt in place.
 */
export async function markSupervisionRead(user: SessionUser, supervisionId: string): Promise<boolean> {
  const supervision = await prisma.supervision.findUnique({
    where: { id: supervisionId },
    select: { projectId: true },
  });
  if (!supervision) return false;
  const project = await loadVisibleProject(user, supervision.projectId);
  if (!project) return false;
  await prisma.supervisionRead.createMany({
    data: [{ supervisionId, userId: user.id, readAt: new Date() }],
    skipDuplicates: true,
  });
  return true;
}
