import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { generateRegistrationCode } from "@/lib/project/registration-code";
import { dictionaries } from "@/i18n/dictionaries";
import { addUtcCalendarDays } from "@/lib/analytics/weeks";
import { zonedDate } from "@/lib/time/zone";
import { toStored } from "@/lib/registro/map";
import { verifyChain } from "@/lib/registro/hash";
import { UserError } from "@/lib/errors/user-error";
import { commitPartidaProgress } from "@/lib/progress/apply";
import * as registroAppend from "@/lib/registro/append";
import { isStalled, lastChange, paceOf, type PacePoint } from "@/lib/progress/pace";
import { paceSentence } from "@/components/progress-chart";
import {
  POINT_CAP,
  PACE_LIST,
  STALLED_CAP,
  getPartidaProgressHistory,
  getProjectPace,
  valueAt,
  type PartidaClock,
} from "@/lib/progress/history";
import { displayProgressEntry, parseProgressEntry, progressEntryText } from "@/lib/progress/text";
import { assertLocalDatabase } from "../e2e/setup/carga-load";

const authMock = vi.hoisted(() => vi.fn());
const revalidatePathMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));

import { concludePartida, reopenPartida } from "@/app/actions/lifecycle";

const ZONE = "America/Santo_Domingo";
const DAY = 86_400_000;

let companyId = "";
let otherCompanyId = "";
let adminId = "";
let otherAdminId = "";
let projectId = "";

const viewer = () => ({ id: adminId, companyId, role: "ADMIN" as const });
const outsider = () => ({ id: otherAdminId, companyId: otherCompanyId, role: "ADMIN" as const });

beforeAll(async () => {
  const s = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  companyId = (await prisma.company.create({ data: { name: `Pace Co ${s}` } })).id;
  otherCompanyId = (await prisma.company.create({ data: { name: `Pace Other ${s}` } })).id;
  adminId = (await prisma.user.create({ data: { email: `pace-adm-${s}@x.do`, name: "Admin", role: "ADMIN", companyId, passwordHash: "x" } })).id;
  otherAdminId = (await prisma.user.create({ data: { email: `pace-out-${s}@x.do`, name: "Outsider", role: "ADMIN", companyId: otherCompanyId, passwordHash: "x" } })).id;
  projectId = (await prisma.project.create({ data: { companyId, name: `Pace Project ${s}`, registrationCode: generateRegistrationCode() } })).id;
});

afterAll(async () => {
  await prisma.notification.deleteMany({ where: { companyId: { in: [companyId, otherCompanyId] } } });
  await prisma.auditLog.deleteMany({ where: { companyId: { in: [companyId, otherCompanyId] } } });
  await prisma.registro.deleteMany({ where: { partida: { projectId } } });
  await prisma.partida.deleteMany({ where: { projectId } });
  await prisma.segment.deleteMany({ where: { projectId } });
  await prisma.project.deleteMany({ where: { id: projectId } });
  await prisma.user.deleteMany({ where: { id: { in: [adminId, otherAdminId] } } });
  await prisma.company.deleteMany({ where: { id: { in: [companyId, otherCompanyId] } } });
  await prisma.$disconnect();
});

function fd(partidaId: string) {
  const f = new FormData();
  f.set("partidaId", partidaId);
  return f;
}

async function at(ms: number, run: () => Promise<unknown>) {
  const spy = vi.spyOn(Date, "now").mockReturnValue(ms);
  try {
    await run();
  } finally {
    spy.mockRestore();
  }
}

function clock(partial: Partial<PartidaClock> & Pick<PartidaClock, "id">): PartidaClock {
  return {
    name: partial.id,
    segmentId: null,
    progressPct: 0,
    priorProgressPct: null,
    completedAt: null,
    events: [],
    firstFrom: null,
    ...partial,
  };
}

describe("pace units", () => {
  const es = { paceDay: dictionaries.es.project.analitica.paceDay, paceWeek: dictionaries.es.project.analitica.paceWeek, paceNone: dictionaries.es.project.analitica.paceNone };
  const en = { paceDay: dictionaries.en.project.analitica.paceDay, paceWeek: dictionaries.en.project.analitica.paceWeek, paceNone: dictionaries.en.project.analitica.paceNone };

  it("reads Victor's 14 → 60 in 2 days as +23 pts/día", () => {
    const start = new Date("2026-04-01T16:00:00.000Z");
    const end = new Date(start.getTime() + 2 * DAY);
    const pace = paceOf([{ at: start, pct: 14 }, { at: end, pct: 60 }], end);
    expect(pace).toEqual({ rounded: 23, unit: "day", perDay: 23 });
    expect(paceSentence(pace, es)).toBe("Ritmo: +23 pts/día");
    expect(paceSentence(pace, en)).toBe("Pace: +23 pts/day");
    expect(paceSentence(pace, es)).not.toContain("161");
    expect(paceSentence(pace, es)).not.toContain("semana");
  });

  it("uses per week from exactly 7 days and per day one millisecond under", () => {
    const start = new Date("2026-04-01T16:00:00.000Z");
    const week = new Date(start.getTime() + 7 * DAY);
    const weekPace = paceOf([{ at: start, pct: 0 }, { at: week, pct: 14 }], week);
    expect(weekPace?.unit).toBe("week");
    expect(weekPace?.rounded).toBe(14);
    expect(paceSentence(weekPace, es)).toBe("Ritmo: +14 pts/semana");

    const almost = new Date(week.getTime() - 1);
    const dayPace = paceOf([{ at: start, pct: 0 }, { at: almost, pct: 14 }], almost);
    expect(dayPace?.unit).toBe("day");
    expect(dayPace?.rounded).toBe(2);
    expect(paceSentence(dayPace, es)).toBe("Ritmo: +2 pts/día");
  });

  it("measures to now, so an idle partida near the window edge stays slow", () => {
    const now = new Date("2026-04-30T16:00:00.000Z");
    const first = new Date(now.getTime() - 20 * DAY);
    const last = new Date(now.getTime() - 14 * DAY + 60_000);
    const pace = paceOf([{ at: first, pct: 10 }, { at: last, pct: 50 }], now);
    expect(pace?.unit).toBe("week");
    expect(pace?.rounded).toBe(20);
  });

  it("never counts the span as under one day", () => {
    const now = new Date("2026-04-30T16:00:00.000Z");
    const first = new Date(now.getTime() - 20_000);
    const last = new Date(now.getTime() - 10_000);
    const pace = paceOf([{ at: first, pct: 10 }, { at: last, pct: 15 }], now);
    expect(pace).toEqual({ rounded: 5, unit: "day", perDay: 5 });
  });

  it("counts a Santo Domingo midnight as one day and a UTC midnight on the same local date as zero", () => {
    const beforeLocalMidnight = new Date("2026-06-01T03:30:00.000Z");
    const afterLocalMidnight = new Date("2026-06-01T04:30:00.000Z");
    const points: PacePoint[] = [
      { at: beforeLocalMidnight, pct: 10 },
      { at: afterLocalMidnight, pct: 18 },
    ];
    expect(lastChange(points, ZONE)).toEqual({ delta: 8, days: 1 });

    const beforeUtcMidnight = new Date("2026-06-01T22:00:00.000Z");
    const afterUtcMidnight = new Date("2026-06-02T02:00:00.000Z");
    expect(lastChange([
      { at: beforeUtcMidnight, pct: 10 },
      { at: afterUtcMidnight, pct: 12 },
    ], ZONE)).toEqual({ delta: 2, days: 0 });
  });
});

describe("feed language", () => {
  const stored = "Avance actualizado: 14% → 60%";
  const near = "Avance actualizado: 14% -> 60%";

  it("localizes the sealed sentence and leaves a near match stored", () => {
    expect(displayProgressEntry(stored, null, 60, dictionaries.es.record.progressEntry)).toBe("Avance actualizado: 14% → 60%");
    expect(displayProgressEntry(stored, null, 60, dictionaries.en.record.progressEntry)).toBe("Progress updated: 14% → 60%");
    expect(displayProgressEntry(near, null, 60, dictionaries.en.record.progressEntry)).toBe(near);
    expect(displayProgressEntry(`${stored} extra`, null, 60, dictionaries.en.record.progressEntry)).toBe(`${stored} extra`);
    expect(displayProgressEntry(stored, "NOTA", 60, dictionaries.en.record.progressEntry)).toBe(stored);
    expect(displayProgressEntry(stored, null, null, dictionaries.en.record.progressEntry)).toBe(stored);
    const legacy = "Avance actualizado: 100% → 60%";
    const over = "Avance actualizado: 101% → 60%";
    expect(parseProgressEntry(legacy)).toEqual({ from: 100, to: 60 });
    expect(displayProgressEntry(legacy, null, 60, dictionaries.en.record.progressEntry)).toBe("Progress updated: 100% → 60%");
    expect(parseProgressEntry(over)).toBeNull();
    expect(displayProgressEntry(over, null, 60, dictionaries.en.record.progressEntry)).toBe(over);
  });
});

describe("stall boundary", () => {
  const now = new Date("2026-06-15T18:00:00.000Z");
  const daysAgo = (n: number) => new Date(now.getTime() - n * DAY);

  it("stalls at exactly 14 local days, not at 13, and never without history or at 0 or concluded", () => {
    const open = (pct: number, at: Date) => isStalled(pct, null, [{ at, pct }], now, ZONE);
    expect(open(40, new Date("2026-06-01T16:00:00.000Z"))).toBe(true);
    expect(open(40, new Date("2026-06-02T16:00:00.000Z"))).toBe(false);
    expect(isStalled(40, null, [], now, ZONE)).toBe(false);
    expect(isStalled(0, null, [{ at: daysAgo(20), pct: 0 }], now, ZONE)).toBe(false);
    expect(isStalled(40, now, [{ at: daysAgo(20), pct: 40 }], now, ZONE)).toBe(false);
  });
});

describe("value before the first entry and before conclusion", () => {
  it("holds the from-number, then the entry, then 100 only from completedAt", () => {
    const first = new Date("2026-03-06T16:00:00.000Z");
    const done = new Date("2026-03-08T16:00:00.000Z");
    const partida = clock({
      id: "c",
      progressPct: 100,
      priorProgressPct: 20,
      completedAt: done,
      firstFrom: { at: first, from: 20 },
      events: [
        { at: first, kind: "progress", pct: 80 },
        { at: done, kind: "conclude", pct: 100 },
      ],
    });
    expect(valueAt(partida, new Date("2026-03-05T20:00:00.000Z"))).toBe(20);
    expect(valueAt(partida, new Date("2026-03-07T20:00:00.000Z"))).toBe(80);
    expect(valueAt(partida, new Date("2026-03-08T20:00:00.000Z"))).toBe(100);
    expect(valueAt(clock({ id: "quiet", progressPct: 30 }), new Date("2026-03-08T20:00:00.000Z"))).toBe(30);
  });
});

describe("sealed progress commit", () => {
  it("rolls the percent back when the registro cannot be written", async () => {
    const partida = await prisma.partida.create({ data: { projectId, name: "Rollback", progressPct: 12 } });
    // authorId is a plain string, not a foreign key, so the failure has to be
    // raised after the real append has written inside the same transaction.
    const real = registroAppend.appendRegistroTx;
    const spy = vi.spyOn(registroAppend, "appendRegistroTx").mockImplementation(async (tx, input) => {
      await real(tx, input);
      throw new Error("forced failure");
    });
    try {
      await expect(commitPartidaProgress(partida.id, adminId, 40)).rejects.toThrow("forced failure");
    } finally {
      spy.mockRestore();
    }
    const after = await prisma.partida.findUniqueOrThrow({ where: { id: partida.id } });
    expect(after.progressPct).toBe(12);
    expect(await prisma.registro.count({ where: { partidaId: partida.id } })).toBe(0);
  });

  it("writes nothing and notifies nobody when the percent does not change", async () => {
    const partida = await prisma.partida.create({ data: { projectId, name: "Same value", progressPct: 12 } });
    const first = await commitPartidaProgress(partida.id, adminId, 33);
    expect(first.changed).toBe(true);
    const link = `/app/partidas/${partida.id}`;
    const before = await prisma.notification.count({ where: { link } });
    const second = await commitPartidaProgress(partida.id, adminId, 33);
    expect(second.changed).toBe(false);
    expect(await prisma.registro.count({ where: { partidaId: partida.id } })).toBe(1);
    expect(await prisma.notification.count({ where: { link } })).toBe(before);

    const row = await prisma.registro.findFirstOrThrow({ where: { partidaId: partida.id } });
    expect(row.text).toBe(progressEntryText(12, 33));
    expect(row.category).toBeNull();
    expect(row.progressPct).toBe(33);
    expect(row.gpsLat).toBeNull();
    expect(row.locationId).toBeNull();
  });

  it("keeps a verifiable chain through two progress entries", async () => {
    const partida = await prisma.partida.create({ data: { projectId, name: "Chain", progressPct: 0 } });
    await commitPartidaProgress(partida.id, adminId, 10);
    await commitPartidaProgress(partida.id, adminId, 22);
    const rows = await prisma.registro.findMany({
      where: { partidaId: partida.id },
      orderBy: [{ serverCreatedAt: "asc" }, { id: "asc" }],
      include: { attachments: true },
    });
    expect(rows.map((row) => row.text)).toEqual([
      progressEntryText(0, 10),
      progressEntryText(10, 22),
    ]);
    expect(verifyChain(rows.map(toStored)).ok).toBe(true);
  });

  it("refuses a manual write once the partida is concluded", async () => {
    const partida = await prisma.partida.create({
      data: { projectId, name: "Already done", progressPct: 100, completedAt: new Date() },
    });
    await expect(commitPartidaProgress(partida.id, adminId, 40)).rejects.toBeInstanceOf(UserError);
    expect(await prisma.registro.count({ where: { partidaId: partida.id } })).toBe(0);
  });
});

describe("history through conclude and reopen", () => {
  it("steps through the sealed percents, 100, and the restored percent", async () => {
    const partida = await prisma.partida.create({ data: { projectId, name: "Lifecycle history", progressPct: 30 } });
    await commitPartidaProgress(partida.id, adminId, 55);
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    await concludePartida(fd(partida.id));
    const concluded = await getPartidaProgressHistory(viewer(), partida.id);
    expect(concluded?.points.map((point) => point.pct)).toEqual([55, 100]);

    await reopenPartida(fd(partida.id));
    const reopened = await getPartidaProgressHistory(viewer(), partida.id);
    expect(reopened?.points.map((point) => point.pct)).toEqual([55, 100, 55]);

    const bare = await prisma.partida.create({
      data: { projectId, name: "Conclusion without audit", progressPct: 100, priorProgressPct: 40, completedAt: new Date("2026-05-01T16:00:00.000Z") },
    });
    const fallback = await getPartidaProgressHistory(viewer(), bare.id);
    expect(fallback?.points.map((point) => point.pct)).toEqual([100]);
  });

  it("returns null for a partida in another company", async () => {
    const partida = await prisma.partida.create({ data: { projectId, name: "Hidden" } });
    expect(await getPartidaProgressHistory(outsider(), partida.id)).toBeNull();
    expect(await getProjectPace(outsider(), projectId)).toBeNull();
  });
});

describe("bloque and obra averages", () => {
  it("keeps 100 as the from-number when a legacy open partida leaves 100", async () => {
    const legacyProjectId = (await prisma.project.create({
      data: { companyId, name: `Legacy ${Date.now()}`, registrationCode: generateRegistrationCode() },
    })).id;
    try {
      const segment = await prisma.segment.create({ data: { projectId: legacyProjectId, name: "Legacy 100" } });
      const starter = await prisma.partida.create({ data: { projectId: legacyProjectId, segmentId: segment.id, name: "Starter", progressPct: 0 } });
      const legacy = await prisma.partida.create({ data: { projectId: legacyProjectId, segmentId: segment.id, name: "Legacy", progressPct: 100 } });
      const day1 = new Date("2026-02-02T16:00:00.000Z");
      const day3 = new Date("2026-02-04T16:00:00.000Z");
      await at(day1.getTime(), () => commitPartidaProgress(starter.id, adminId, 10));
      await at(day3.getTime(), () => commitPartidaProgress(legacy.id, adminId, 60));
      const pace = await getProjectPace(viewer(), legacyProjectId, { now: new Date("2026-02-04T20:00:00.000Z"), zone: ZONE });
      const series = pace?.segments.find((row) => row.segmentId === segment.id);
      expect(series?.days.find((point) => point.day === "2026-02-03")?.pct).toBe(55);
      expect(series?.days.find((point) => point.day === "2026-02-04")?.pct).toBe(35);
    } finally {
      await prisma.registro.deleteMany({ where: { partida: { projectId: legacyProjectId } } });
      await prisma.partida.deleteMany({ where: { projectId: legacyProjectId } });
      await prisma.segment.deleteMany({ where: { projectId: legacyProjectId } });
      await prisma.project.delete({ where: { id: legacyProjectId } }).catch(() => undefined);
    }
  });

  it("includes the two partidas that never changed", async () => {
    const segment = await prisma.segment.create({ data: { projectId, name: "Tres" } });
    const changed = await prisma.partida.create({ data: { projectId, segmentId: segment.id, name: "Changed", progressPct: 0 } });
    await prisma.partida.create({ data: { projectId, segmentId: segment.id, name: "Quiet B", progressPct: 20 } });
    await prisma.partida.create({ data: { projectId, segmentId: segment.id, name: "Quiet C", progressPct: 40 } });
    await prisma.partida.create({ data: { projectId, segmentId: segment.id, name: "Gone", progressPct: 99, deletedAt: new Date() } });
    const when = new Date("2026-05-04T16:00:00.000Z");
    await at(when.getTime(), () => commitPartidaProgress(changed.id, adminId, 10));
    const pace = await getProjectPace(viewer(), projectId, { now: new Date(when.getTime() + 60_000), zone: ZONE });
    const series = pace?.segments.find((row) => row.segmentId === segment.id);
    const day = series?.days.find((point) => point.day === "2026-05-04");
    expect(day?.pct).toBe(23);
  });

  it("uses the from-number on days before a later entry, and 100 only after conclusion", async () => {
    const segment = await prisma.segment.create({ data: { projectId, name: "Días" } });
    const early = await prisma.partida.create({ data: { projectId, segmentId: segment.id, name: "Early", progressPct: 0 } });
    const held = await prisma.partida.create({ data: { projectId, segmentId: segment.id, name: "Held", progressPct: 40 } });
    const later = await prisma.partida.create({ data: { projectId, segmentId: segment.id, name: "Later", progressPct: 20 } });
    const day1 = new Date("2026-03-02T16:00:00.000Z");
    const day5 = new Date("2026-03-06T16:00:00.000Z");
    await at(day1.getTime(), () => commitPartidaProgress(early.id, adminId, 10));
    await at(day5.getTime(), () => commitPartidaProgress(later.id, adminId, 80));
    const beforeClose = new Date("2026-03-06T20:00:00.000Z");
    const open = await getProjectPace(viewer(), projectId, { now: beforeClose, zone: ZONE });
    const openSeries = open?.segments.find((row) => row.segmentId === segment.id);
    expect(openSeries?.days.find((point) => point.day === "2026-03-02")?.pct).toBe(23);
    expect(openSeries?.days.find((point) => point.day === "2026-03-05")?.pct).toBe(23);
    expect(openSeries?.days.find((point) => point.day === "2026-03-06")?.pct).toBe(43);
    expect(openSeries?.days[0]?.day).toBe("2026-03-02");
    expect(open?.since).toBe("2026-03-02");

    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    await concludePartida(fd(held.id));
    const now = new Date();
    const closed = await getProjectPace(viewer(), projectId, { now, zone: ZONE });
    const closedSeries = closed?.segments.find((row) => row.segmentId === segment.id);
    const today = zonedDate(now, ZONE);
    const yesterday = addUtcCalendarDays(today, -1);
    expect(closedSeries?.days.find((point) => point.day === yesterday)?.pct).toBe(43);
    expect(closedSeries?.days.find((point) => point.day === today)?.pct).toBe(63);
  });
});

describe("caps", () => {
  it("keeps the newest 100 chart points", async () => {
    const partida = await prisma.partida.create({ data: { projectId, name: "Capped", progressPct: 0 } });
    for (let i = 1; i <= POINT_CAP + 1; i++) {
      await commitPartidaProgress(partida.id, adminId, i % 2 === 1 ? 1 : 2);
    }
    const history = await getPartidaProgressHistory(viewer(), partida.id);
    expect(history?.points).toHaveLength(POINT_CAP);
    expect(history?.points[0]?.pct).toBe(2);
    expect(history?.since).toBe(zonedDate(new Date(history!.points[0].at), ZONE));
  }, 120_000);

  it("lists five fastest and leaves the rest for slowest, and caps stalled rows", async () => {
    const rankProjectId = (await prisma.project.create({
      data: { companyId, name: `Rank ${Date.now()}`, registrationCode: generateRegistrationCode() },
    })).id;
    try {
      const segment = await prisma.segment.create({ data: { projectId: rankProjectId, name: "Rank" } });
      const now = new Date();
      const today = zonedDate(now, ZONE);
      const start = new Date(`${addUtcCalendarDays(today, -2)}T16:00:00.000Z`);
      const end = new Date(`${addUtcCalendarDays(today, -1)}T16:00:00.000Z`);
      const rates = [10, 20, 30, 40, 50, 60];
      for (const rate of rates) {
        const partida = await prisma.partida.create({
          data: { projectId: rankProjectId, segmentId: segment.id, name: `Rate ${String(rate).padStart(2, "0")}`, progressPct: 0 },
        });
        await at(start.getTime(), () => commitPartidaProgress(partida.id, adminId, 1));
        await at(end.getTime(), () => commitPartidaProgress(partida.id, adminId, 1 + rate));
      }
      const stalledAt = new Date(`${addUtcCalendarDays(today, -14)}T16:00:00.000Z`);
      const recentAt = new Date(`${addUtcCalendarDays(today, -13)}T16:00:00.000Z`);
      for (let i = 1; i <= STALLED_CAP + 1; i++) {
        const partida = await prisma.partida.create({
          data: { projectId: rankProjectId, segmentId: segment.id, name: `Stall ${String(i).padStart(2, "0")}`, progressPct: 0 },
        });
        await at(stalledAt.getTime(), () => commitPartidaProgress(partida.id, adminId, 15));
      }
      const fresh = await prisma.partida.create({ data: { projectId: rankProjectId, segmentId: segment.id, name: "Recent", progressPct: 0 } });
      await at(recentAt.getTime(), () => commitPartidaProgress(fresh.id, adminId, 15));
      const zero = await prisma.partida.create({ data: { projectId: rankProjectId, segmentId: segment.id, name: "Zero", progressPct: 5 } });
      await at(stalledAt.getTime(), () => commitPartidaProgress(zero.id, adminId, 0));
      await prisma.partida.create({
        data: {
          projectId: rankProjectId, segmentId: segment.id, name: "Done stall",
          progressPct: 100, priorProgressPct: 8, completedAt: new Date(),
        },
      });
      await prisma.partida.create({ data: { projectId: rankProjectId, segmentId: segment.id, name: "No history", progressPct: 50 } });

      const pace = await getProjectPace(viewer(), rankProjectId, { now, zone: ZONE });
      const names = (rows: { name: string }[]) => rows.map((row) => row.name);
      expect(pace?.fastest).toHaveLength(PACE_LIST);
      expect(names(pace?.fastest ?? [])).toEqual(["Rate 60", "Rate 50", "Rate 40", "Rate 30", "Rate 20"]);
      expect(names(pace?.slowest ?? [])).toEqual(["Rate 10"]);
      expect(pace?.stalled).toHaveLength(STALLED_CAP);
      expect(pace?.stalledMore).toBe(1);
      expect(names(pace?.stalled ?? [])).not.toContain("Stall 21");
      expect(pace?.stalled.some((row) => row.name === "Recent")).toBe(false);
      expect(pace?.stalled.some((row) => row.name === "Zero")).toBe(false);
      expect(pace?.stalled.some((row) => row.name === "Done stall")).toBe(false);
      expect(pace?.stalled.some((row) => row.name === "No history")).toBe(false);
    } finally {
      await prisma.registro.deleteMany({ where: { partida: { projectId: rankProjectId } } });
      await prisma.partida.deleteMany({ where: { projectId: rankProjectId } });
      await prisma.segment.deleteMany({ where: { projectId: rankProjectId } });
      await prisma.project.delete({ where: { id: rankProjectId } }).catch(() => undefined);
    }
  }, 120_000);
});

describe("300 partidas", () => {
  it("answers the obra pace for 300 partidas on localhost in under a second", async () => {
    assertLocalDatabase();
    const segment = await prisma.segment.create({ data: { projectId, name: "Carga pace" } });
    await prisma.partida.createMany({
      data: Array.from({ length: 300 }, (_, i) => ({
        projectId,
        segmentId: segment.id,
        name: `Load ${String(i + 1).padStart(3, "0")}`,
        progressPct: i % 50,
      })),
    });
    const first = await prisma.partida.findFirstOrThrow({
      where: { segmentId: segment.id, name: "Load 001" },
      select: { id: true },
    });
    await commitPartidaProgress(first.id, adminId, 9);
    const started = Date.now();
    const pace = await getProjectPace(viewer(), projectId, { now: new Date(), zone: ZONE });
    const ms = Date.now() - started;
    console.log(`q7b 300-partida pace: ${ms}ms`);
    expect(pace?.since).not.toBeNull();
    expect(pace?.segments.find((row) => row.segmentId === segment.id)?.days.length).toBeGreaterThan(0);
    expect(ms, `pace query ${ms}ms`).toBeLessThan(1000);
  }, 60_000);
});
