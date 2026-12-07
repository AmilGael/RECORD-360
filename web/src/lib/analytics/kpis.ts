import { prisma } from "@/lib/db";

/** The four tiles the Analítica page can paint before the charts. */
export async function loadHeadlineCounts(projectId: string, now: Date) {
  const [openCambios, criticalAlerts, overdueReminders] = await Promise.all([
    prisma.changeRequest.count({ where: { projectId, status: "OPEN" } }),
    prisma.changeRequest.count({
      where: { projectId, status: "OPEN", kind: "ALERT", severity: "CRITICAL" },
    }),
    prisma.registro.count({
      where: {
        partida: { projectId, deletedAt: null },
        reminderDueAt: { lt: now },
        reminderResolvedAt: null,
      },
    }),
  ]);
  return { openCambios, criticalAlerts, overdueReminders };
}
