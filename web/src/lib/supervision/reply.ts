import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { UserError } from "@/lib/errors/user-error";
import type { SessionUser } from "@/lib/authz/projects";
import { messageFields } from "@/lib/notifications/messages";
import { notifyEvent } from "@/lib/notifications/events";
import { loadVisibleProject } from "./access";
import { GENESIS_HASH, MAX_REPLY } from "./limits";
import { replySeal } from "./seal";

export async function replyToSupervision(user: SessionUser, supervisionId: string, text: string) {
  const body = text.trim();
  if (!body) throw new UserError("supervisionReplyEmpty");
  if (body.length > MAX_REPLY) throw new UserError("supervisionTextTooLong");

  const supervision = await prisma.supervision.findUnique({
    where: { id: supervisionId },
    select: { id: true, projectId: true, authorId: true },
  });
  if (!supervision) throw new UserError("unauthorized");
  const project = await loadVisibleProject(user, supervision.projectId);
  if (!project) throw new UserError("unauthorized");

  const author = await prisma.user.findUnique({
    where: { id: user.id },
    select: { name: true, role: true },
  });
  if (!author) throw new UserError("unauthorized");

  return prisma.$transaction(async (tx) => {
    // Serialize concurrent replies on this supervision so position and prevHash
    // chain cleanly instead of colliding on the unique (supervisionId, position) index.
    await tx.$queryRaw`SELECT 1 FROM "Supervision" WHERE id = ${supervisionId} FOR UPDATE`;
    const previous = await tx.supervisionReply.findMany({
      where: { supervisionId },
      orderBy: { position: "asc" },
      select: { position: true, authorId: true, hash: true },
    });
    const position = previous.length;
    const prevHash = previous.length === 0 ? GENESIS_HASH : previous[previous.length - 1].hash;
    const hash = replySeal({
      supervisionId,
      position,
      authorId: user.id,
      authorName: author.name,
      authorRole: author.role,
      text: body,
      prevHash,
    });
    const reply = await tx.supervisionReply.create({
      data: {
        supervisionId,
        position,
        authorId: user.id,
        authorName: author.name,
        authorRole: author.role,
        text: body,
        prevHash,
        hash,
        serverCreatedAt: new Date(),
      },
      select: { id: true },
    });

    const recipients = new Set<string>([supervision.authorId, ...previous.map((row) => row.authorId)]);
    recipients.delete(user.id);
    if (recipients.size > 0) {
      const fields = messageFields("supervision.replied", { project: project.name, name: author.name });
      await notifyEvent(
        {
          key: "supervision.replied",
          companyId: project.companyId,
          actorId: user.id,
          projectId: project.id,
          recipientIds: [...recipients],
          title: fields.title,
          body: fields.body,
          messageKey: fields.messageKey,
          messageParams: fields.messageParams as Prisma.InputJsonValue,
          link: `/app/projects/${project.id}/supervisiones/${supervisionId}`,
        },
        tx,
      );
    }
    return reply;
  });
}
