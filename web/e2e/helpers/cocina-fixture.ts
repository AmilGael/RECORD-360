import { PrismaClient } from "@prisma/client";
import { OBRA } from "./partida";
import { assertLocalDatabase } from "../setup/carga-load";

export const CONCLUDED_PARTIDA = "R-21 partida concluida";
const LONG_BLOCK = 13;

/**
 * What the grouped Cocina specs need, whatever the database held before:
 * Cocina in the demo obra has at least 13 live partidas (so it lists as rows),
 * and "R-21 partida concluida" is concluded and still needs a signature.
 * Idempotent and race-safe (an advisory lock serialises workers); names are
 * fixed and looked up before creating. Signatures and registros are never
 * touched: a signature older than the conclusion no longer counts (the same
 * rule as Pendientes), so a signed or reopened fixture is concluded again from now.
 */
export async function ensureCocinaFixture(): Promise<void> {
  assertLocalDatabase();
  const prisma = new PrismaClient();
  try {
    const segment = await prisma.segment.findFirst({
      where: { name: "Cocina", project: { name: OBRA } },
      select: { id: true, projectId: true },
    });
    if (!segment) throw new Error(`Run the @setup fixture first: no Cocina block in ${OBRA}.`);
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(360021)`;
      const existing = await tx.partida.findFirst({
        where: { segmentId: segment.id, name: CONCLUDED_PARTIDA, deletedAt: null },
        select: { id: true, completedAt: true, signatures: { select: { signedAt: true } } },
      });
      if (!existing) {
        await tx.partida.create({
          data: { projectId: segment.projectId, segmentId: segment.id, name: CONCLUDED_PARTIDA, progressPct: 100, completedAt: new Date() },
        });
      } else {
        const done = existing.completedAt;
        const signed = done !== null && existing.signatures.some((s) => s.signedAt >= done);
        if (done === null || signed) {
          // Strictly after every signature it already has, so none of them counts.
          const latest = Math.max(0, ...existing.signatures.map((s) => s.signedAt.getTime()));
          const completedAt = new Date(Math.max(Date.now(), latest + 1));
          await tx.partida.update({ where: { id: existing.id }, data: { progressPct: 100, completedAt } });
        }
      }
      // Count only rows actually added: a filler name that already exists does
      // not move the block closer to the threshold.
      let live = await tx.partida.count({ where: { segmentId: segment.id, deletedAt: null } });
      for (let i = 1; live < LONG_BLOCK; i++) {
        const name = `R-08 fila ${i}`;
        const have = await tx.partida.findFirst({ where: { segmentId: segment.id, name, deletedAt: null }, select: { id: true } });
        if (have) continue;
        await tx.partida.create({ data: { projectId: segment.projectId, segmentId: segment.id, name, progressPct: 10 } });
        live++;
      }
    });
  } finally {
    await prisma.$disconnect();
  }
}
