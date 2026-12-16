import { prisma } from "@/lib/db";
import { appendRegistroTx } from "@/lib/registro/append";
import { lockPartidaLedger } from "@/lib/registro/ledger-lock";
import { retryOnConflict } from "@/lib/registro/retry";
import { UserError } from "@/lib/errors/user-error";
import { progressEntryText } from "./text";

export type ProgressCommit = { changed: false } | { changed: true; registroId: string };

/**
 * Guarded progress write and the sealed registro share one transaction inside
 * the ledger's retry. A failure in the append rolls the percent back; saving
 * the current percent writes nothing.
 */
export async function commitPartidaProgress(
  partidaId: string,
  authorId: string,
  progressPct: number,
): Promise<ProgressCommit> {
  return retryOnConflict(() => prisma.$transaction(async (tx) => {
    await lockPartidaLedger(tx, partidaId);
    const current = await tx.partida.findUnique({
      where: { id: partidaId },
      select: { progressPct: true, completedAt: true, deletedAt: true },
    });
    if (!current || current.deletedAt) throw new Error("Forbidden");
    if (current.completedAt) throw new UserError("progressConcluded");
    if (current.progressPct === progressPct) return { changed: false };
    const updated = await tx.partida.updateMany({
      where: { id: partidaId, completedAt: null, deletedAt: null },
      data: { progressPct },
    });
    if (updated.count === 0) throw new UserError("progressConcluded");
    const registro = await appendRegistroTx(tx, {
      partidaId,
      authorId,
      category: null,
      text: progressEntryText(current.progressPct, progressPct),
      progressPct,
      gpsLat: null,
      gpsLng: null,
      locationId: null,
      attachments: [],
    });
    return { changed: true, registroId: registro.id };
  }));
}
