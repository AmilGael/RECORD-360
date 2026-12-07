import { describe, expect, it } from "vitest";
import { obraRisk, stalePartidaCount } from "@/lib/work/obra-risk";

// R-07: each obra card carries one risk signal, the most urgent one.

const NOW = Date.parse("2026-12-02T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW - n * 86_400_000);

describe("obraRisk", () => {
  it("puts critical solicitudes first, then overdue reminders, then stalled partidas", () => {
    expect(obraRisk({ critical: 1, overdue: 2, stale: 3 })).toEqual({ kind: "critical", count: 1 });
    expect(obraRisk({ critical: 0, overdue: 2, stale: 3 })).toEqual({ kind: "overdue", count: 2 });
    expect(obraRisk({ critical: 0, overdue: 0, stale: 3 })).toEqual({ kind: "stale", count: 3 });
  });

  it("says nothing when nothing is at risk", () => {
    expect(obraRisk({ critical: 0, overdue: 0, stale: 0 })).toBeNull();
  });
});

describe("stalePartidaCount", () => {
  it("counts open partidas whose last registro is 14 days old or more", () => {
    const rows = [
      { completedAt: null, lastActivityAt: daysAgo(20) },
      { completedAt: null, lastActivityAt: daysAgo(14) },
      { completedAt: null, lastActivityAt: daysAgo(13) },
      { completedAt: null, lastActivityAt: null }, // nothing recorded yet is not "14 days"
      { completedAt: daysAgo(18), lastActivityAt: daysAgo(18) }, // concluded never counts
    ];
    expect(stalePartidaCount(rows, NOW)).toBe(2);
  });
});
