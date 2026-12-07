import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { generateRegistrationCode } from "@/lib/project/registration-code";
import { countActionUnread, countUnreadByLane, getNotificationSections } from "@/lib/notifications/sections";
import { laneForNotificationQuery, laneOfEvent } from "@/lib/work/action-rules";

const authMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { markAllNotificationsRead, markNotificationRead, markNotificationsDone } from "@/app/actions/notifications";

// R-05: "Requiere acción" and "Actividad" lanes, critical pinning, Hecho and
// the per-block, per-day rollup of completions.

let companyId = "", projectId = "", segmentId = "", otherSegmentId = "";
const users: string[] = [];
const partidas: string[] = [];
const page = { unreadPage: 1, readPage: 1, pageSize: 25 };

beforeAll(async () => {
  const s = `lanes-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  companyId = (await prisma.company.create({ data: { name: `Lanes Co ${s}` } })).id;
  projectId = (await prisma.project.create({ data: { companyId, name: `Lanes ${s}`, registrationCode: generateRegistrationCode() } })).id;
  segmentId = (await prisma.segment.create({ data: { projectId, name: "Oficina de Mantenimiento" } })).id;
  otherSegmentId = (await prisma.segment.create({ data: { projectId, name: "Cocina" } })).id;
  for (let i = 0; i < 6; i++) {
    const segment = i < 4 ? segmentId : otherSegmentId;
    partidas.push((await prisma.partida.create({ data: { projectId, segmentId: segment, name: `P${i}` } })).id);
  }
});

afterAll(async () => {
  await prisma.notification.deleteMany({ where: { companyId } });
  await prisma.changeRequest.deleteMany({ where: { projectId } });
  await prisma.partida.deleteMany({ where: { projectId } });
  await prisma.segment.deleteMany({ where: { projectId } });
  await prisma.project.deleteMany({ where: { id: projectId } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.company.deleteMany({ where: { id: companyId } });
  await prisma.$disconnect();
});

async function newUser() {
  const s = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const id = (await prisma.user.create({ data: { email: `lane-${s}@x.do`, name: "L", role: "MANAGER", companyId, passwordHash: "x" } })).id;
  users.push(id);
  return id;
}

function seed(userId: string, rows: { eventKey: string; title: string; severity?: "SUCCESS" | "IMPORTANT" | "CRITICAL"; link?: string; createdAt?: Date; readAt?: Date }[]) {
  return prisma.notification.createMany({
    data: rows.map((r) => ({ companyId, userId, projectId, type: r.eventKey, ...r })),
  });
}

const completion = (i: number, createdAt: string) => ({
  eventKey: "partida.completed", severity: "SUCCESS" as const, title: `Partida concluida: P${i}`,
  link: `/app/partidas/${partidas[i]}`, createdAt: new Date(createdAt),
});

async function request(code: string, status: "OPEN" | "INTEGRATED") {
  const cr = await prisma.changeRequest.create({
    data: { projectId, code, title: code, authorId: users[0] ?? "x", severity: "CRITICAL", status },
  });
  return `/app/projects/${projectId}/cambios/${cr.id}`;
}

const titles = (items: { title: string }[]) => items.map((i) => i.title);

describe("lanes", () => {
  it("puts requests, alerts, failed reports and anything critical in the action lane", () => {
    expect(["request.created", "alert.created", "cambio.created", "informe.failed"].map((k) => laneOfEvent(k))).toEqual(Array(4).fill("action"));
    expect(["partida.completed", "partida.reopened", "informe.ready", "reminder.resolved", "request.resolved", "block.created"].map((k) => laneOfEvent(k)))
      .toEqual(Array(6).fill("activity"));
    expect(laneOfEvent("delete.permanent", "CRITICAL")).toBe("action");
  });

  it("keeps a non-action type with critical severity in the action lane", () => {
    expect(laneForNotificationQuery("partida.completed", "CRITICAL", "activity")).toBe("action");
    expect(laneForNotificationQuery("partida.completed", undefined, "activity")).toBe("activity");
    expect(laneForNotificationQuery(undefined, "CRITICAL", "activity")).toBe("action");
    expect(laneForNotificationQuery(undefined, "SUCCESS", "activity")).toBe("activity");
    expect(laneForNotificationQuery(undefined, undefined, undefined)).toBe("action");
    expect(laneForNotificationQuery("request.created", undefined, "activity")).toBe("action");
  });

  it("splits the rows and counts only unread action rows in the badge", async () => {
    const userId = await newUser();
    await seed(userId, [
      { eventKey: "request.created", severity: "IMPORTANT", title: "request" },
      { eventKey: "informe.failed", severity: "IMPORTANT", title: "report failed" },
      { eventKey: "alert.created", severity: "IMPORTANT", title: "read alert", readAt: new Date() },
      { eventKey: "partida.reopened", severity: "SUCCESS", title: "reopened" },
      { eventKey: "block.created", title: "no severity" },
    ]);
    const action = await getNotificationSections(userId, { lane: "action" }, page);
    expect(titles(action.unread.items).sort()).toEqual(["report failed", "request"]);
    expect(titles(action.read.items)).toEqual(["read alert"]);
    const activity = await getNotificationSections(userId, { lane: "activity" }, page);
    expect(titles(activity.unread.items).sort()).toEqual(["no severity", "reopened"]);
    expect(await countActionUnread(userId)).toBe(2);
  });

  it("keeps unresolved critical rows past the pin cap in the lists", async () => {
    const userId = await newUser();
    await seed(userId, Array.from({ length: 51 }, (_, i) => ({
      eventKey: "alert.created",
      severity: "CRITICAL" as const,
      title: `crit ${String(i).padStart(2, "0")}`,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
    })));
    const action = await getNotificationSections(userId, { lane: "action" }, page);
    const seen = [
      ...action.pinned.map((n) => n.title),
      ...action.unread.items.map((n) => n.title),
      ...action.read.items.map((n) => n.title),
    ];
    expect(action.pinned).toHaveLength(50);
    expect(new Set(seen).size).toBe(51);
    expect(action.unread.total + action.read.total).toBe(1);
    expect(seen).toContain("crit 00");
  });

  it("pins unresolved critical items above the action lane", async () => {
    const userId = await newUser();
    const open = await request("SC-2", "OPEN");
    const closed = await request("SC-3", "INTEGRATED");
    await seed(userId, [
      { eventKey: "request.created", severity: "CRITICAL", title: "SC-2 rehacer la orden", link: open, createdAt: new Date("2026-01-01T10:00:00Z"), readAt: new Date() },
      { eventKey: "request.created", severity: "CRITICAL", title: "SC-3 resolved", link: closed },
      { eventKey: "request.created", severity: "IMPORTANT", title: "newer request" },
    ]);
    const action = await getNotificationSections(userId, { lane: "action" }, page);
    expect(titles(action.pinned)).toEqual(["SC-2 rehacer la orden"]);
    expect(titles(action.unread.items).sort()).toEqual(["SC-3 resolved", "newer request"]);
    expect(action.read.items).toEqual([]);
  });

  it("Hecho clears an item from the inbox, the badge and the pins, and marks it read", async () => {
    const userId = await newUser();
    const other = await newUser();
    await seed(userId, [{ eventKey: "alert.created", severity: "CRITICAL", title: "mine" }]);
    await seed(other, [{ eventKey: "alert.created", severity: "CRITICAL", title: "theirs" }]);
    const rows = await prisma.notification.findMany({ where: { userId: { in: [userId, other] } } });

    authMock.mockResolvedValue({ user: { id: userId, companyId, role: "MANAGER" } });
    const fd = new FormData();
    for (const r of rows) fd.append("id", r.id);
    await markNotificationsDone(fd);

    const mine = await getNotificationSections(userId, { lane: "action" }, page);
    expect([mine.pinned, mine.unread.items, mine.read.items]).toEqual([[], [], []]);
    expect(await countActionUnread(userId)).toBe(0);
    const done = await getNotificationSections(userId, { lane: "action", status: "done" }, page);
    expect(titles(done.read.items)).toEqual(["mine"]);
    expect(done.read.items[0].readAt).not.toBeNull();
    // Another person's row is untouched.
    expect(await countActionUnread(other)).toBe(1);
  });

  it("marks several rows read at once, and mark-all stays inside its lane", async () => {
    const userId = await newUser();
    await seed(userId, [
      { eventKey: "request.created", title: "a" },
      { eventKey: "request.created", title: "b" },
      { eventKey: "block.created", title: "c" },
      { eventKey: "informe.failed", title: "d" },
    ]);
    authMock.mockResolvedValue({ user: { id: userId, companyId, role: "MANAGER" } });
    const ids = (await prisma.notification.findMany({ where: { userId, title: { in: ["a", "b"] } } })).map((r) => r.id);
    const fd = new FormData();
    for (const id of ids) fd.append("id", id);
    await markNotificationRead(fd);
    expect(await countActionUnread(userId)).toBe(1);

    const activity = new FormData();
    activity.set("lane", "activity");
    await markAllNotificationsRead(activity);
    expect(await countActionUnread(userId)).toBe(1);
    expect((await getNotificationSections(userId, { lane: "activity" }, page)).unread.total).toBe(0);
  });

  it("counts a lane pill by rolled-up groups, the same way the list does", async () => {
    const userId = await newUser();
    await seed(userId, [
      completion(0, "2026-03-10T14:00:00Z"),
      completion(1, "2026-03-10T15:00:00Z"),
      completion(2, "2026-03-10T16:00:00Z"),
      completion(3, "2026-03-10T17:00:00Z"),
      { eventKey: "request.created", severity: "IMPORTANT", title: "one request" },
    ]);
    const sections = await getNotificationSections(userId, { lane: "activity" }, page);
    const counts = await countUnreadByLane(userId);
    expect(sections.unread.total).toBe(1);
    expect(counts.activity).toBe(1);
    expect(counts.action).toBe(1);
  });

  it("rolls completions into one row per block per day in the app time zone", async () => {
    const userId = await newUser();
    await seed(userId, [
      completion(0, "2026-03-10T14:00:00Z"),
      completion(1, "2026-03-10T15:00:00Z"),
      completion(2, "2026-03-10T16:00:00Z"),
      // 23:30 on the 10th in Santo Domingo.
      completion(3, "2026-03-11T03:30:00Z"),
      completion(4, "2026-03-10T14:00:00Z"),
      completion(0, "2026-03-12T14:00:00Z"),
    ]);
    const { unread } = await getNotificationSections(userId, { lane: "activity" }, page);
    expect(unread.total).toBe(3);
    const rolled = unread.items.find((i) => i.rollup)!;
    expect(rolled.rollup).toMatchObject({ block: "Oficina de Mantenimiento", partidas: 4 });
    expect(rolled.ids).toHaveLength(4);
    expect(rolled.link).toBe(`/app/projects/${projectId}?block=${segmentId}`);
    expect(unread.items.filter((i) => !i.rollup).map((i) => i.title).sort()).toEqual(["Partida concluida: P0", "Partida concluida: P4"]);

    const one = await getNotificationSections(userId, { lane: "activity" }, { ...page, pageSize: 1 });
    expect([one.unread.items.length, one.unread.total]).toEqual([1, 3]);
  });
});
