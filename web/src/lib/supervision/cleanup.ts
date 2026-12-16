import { prisma } from "@/lib/db";
import { storage } from "@/lib/storage";

/** Deletes staged objects from a sync that never sealed. Bounded so a request stays short. */
export async function sweepExpiredStaging(limit = 50): Promise<number> {
  const rows = await prisma.supervisionPhotoStaging.findMany({
    where: { expiresAt: { lt: new Date() } },
    take: limit,
    orderBy: { expiresAt: "asc" },
  });
  let removed = 0;
  for (const row of rows) {
    const used = await prisma.supervisionPhoto.findFirst({
      where: { OR: [{ key: row.key }, { pdfKey: row.pdfKey }] },
      select: { id: true },
    });
    if (!used) {
      await storage.remove?.(row.key).catch(() => {});
      await storage.remove?.(row.pdfKey).catch(() => {});
    }
    await prisma.supervisionPhotoStaging.delete({ where: { id: row.id } });
    removed += 1;
  }
  return removed;
}
