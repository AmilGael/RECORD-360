// Server side of the due date: its audit row, written by create and by edit.
import type { Prisma } from "@prisma/client";
import { writeAudit } from "@/lib/audit/log";
import { dueDateIso } from "@/lib/partida/due-date";

export async function writeDueDateAudit(
  tx: Prisma.TransactionClient,
  input: { companyId: string; actorId: string; partida: { id: string; name: string; projectId: string }; from: Date | null; to: Date | null },
) {
  const from = dueDateIso(input.from);
  const to = dueDateIso(input.to);
  await writeAudit(tx, {
    companyId: input.companyId,
    actorId: input.actorId,
    action: "partida.due_date",
    targetType: "Partida",
    targetId: input.partida.id,
    summary: `Fecha límite de partida: ${input.partida.name}: ${from ?? "sin fecha"} -> ${to ?? "sin fecha"}`,
    metadata: { projectId: input.partida.projectId, from, to },
  });
}
