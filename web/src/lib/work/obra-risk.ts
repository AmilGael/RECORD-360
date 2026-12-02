import { activityAging } from "@/lib/partida/aging";

export type ObraRisk = { kind: "critical" | "overdue" | "stale"; count: number };

/** The one risk an obra card shows: the most urgent thing waiting on it. */
export function obraRisk(counts: { critical: number; overdue: number; stale: number }): ObraRisk | null {
  for (const kind of ["critical", "overdue", "stale"] as const) {
    if (counts[kind] > 0) return { kind, count: counts[kind] };
  }
  return null;
}

/** Open partidas whose last registro is 14 days old or more. */
export function stalePartidaCount(rows: { completedAt: Date | null; lastActivityAt: Date | null }[], now = Date.now()): number {
  return rows.filter((r) => !r.completedAt && activityAging(r.lastActivityAt?.toISOString(), now) === "14").length;
}
