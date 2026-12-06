import type { Prisma } from "@prisma/client";
import type { Dict } from "@/i18n/dictionaries";
import { prisma } from "@/lib/db";
import type { ServerErrorKey } from "@/lib/errors/user-error";
import { notifyEvent } from "@/lib/notifications/events";
import { projectTabHref } from "@/lib/project/tabs";
import { INFORME_JOB_TIMEOUT_MS } from "./timeout";

export type InformeOutcome = { contentMd: string } | { error: ServerErrorKey };

type Job = { id: string; projectId: string; requestedById: string; brief: string };

async function finish(
  job: Job,
  companyId: string,
  t: Dict,
  where: Prisma.InformeWhereInput,
  outcome: InformeOutcome,
): Promise<boolean> {
  const finishedAt = new Date();
  return prisma.$transaction(async (tx) => {
    const ready = "contentMd" in outcome;
    const changed = await tx.informe.updateMany({
      where: { id: job.id, ...where },
      data: ready
        ? { status: "READY", contentMd: outcome.contentMd, finishedAt, generatedAt: finishedAt, errorMessage: null }
        : { status: "FAILED", finishedAt, errorMessage: outcome.error },
    });
    if (!changed.count) return false;

    // The winning transition and its notification commit together.
    await notifyEvent({
      companyId,
      actorId: job.requestedById,
      recipientIds: [job.requestedById],
      projectId: job.projectId,
      link: projectTabHref(job.projectId, "informes"),
      key: ready ? "informe.ready" : "informe.failed",
      title: ready ? t.informes.notifyReady : t.informes.notifyFailed,
      body: ready ? job.brief.slice(0, 140) : t.serverErrors[outcome.error],
      messageKey: ready ? "informe.ready" : "informe.failed",
      messageParams: ready ? { brief: job.brief.slice(0, 140) } : { error: outcome.error },
    }, tx);
    return true;
  });
}

export function finishInforme(job: Job, companyId: string, t: Dict, outcome: InformeOutcome) {
  return finish(job, companyId, t, { status: "PENDING" }, outcome);
}

export async function expireInformes(projectId: string, companyId: string, t: Dict, id?: string) {
  const staleAt = new Date(Date.now() - INFORME_JOB_TIMEOUT_MS);
  const expired = {
    OR: [
      { status: "PENDING", startedAt: { lte: staleAt } },
      // Older orphan rows can be missing startedAt. A queued job whose
      // invocation vanished before it could claim the row also needs recovery.
      { status: { in: ["PENDING", "QUEUED"] }, startedAt: null, createdAt: { lte: staleAt } },
    ],
  } satisfies Prisma.InformeWhereInput;
  const jobs = await prisma.informe.findMany({
    where: { ...expired, id, projectId, project: { companyId } },
    select: { id: true, projectId: true, requestedById: true, brief: true },
  });
  for (const job of jobs) {
    await finish(job, companyId, t, expired, { error: "informeTimedOut" });
  }
}
