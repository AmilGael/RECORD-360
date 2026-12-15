import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { generateRegistrationCode } from "@/lib/project/registration-code";

const authMock = vi.hoisted(() => vi.fn());
const revalidatePathMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));

import { notifyEvent, MUTABLE_EVENT_KEYS, EVENT_KEYS } from "@/lib/notifications/events";
import { updateNotificationPrefs } from "@/app/actions/notification-prefs";

let companyId = "", adminId = "", managerId = "", projectId = "";

beforeAll(async () => {
  const s = `mute-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  companyId = (await prisma.company.create({ data: { name: `Mute Co ${s}` } })).id;
  adminId = (await prisma.user.create({ data: { email: `admin-${s}@x.do`, name: "Admin", role: "ADMIN", companyId, passwordHash: "x" } })).id;
  managerId = (await prisma.user.create({ data: { email: `mgr-${s}@x.do`, name: "Mgr", role: "MANAGER", companyId, passwordHash: "x" } })).id;
  projectId = (await prisma.project.create({ data: { companyId, name: `Mute Project ${s}`, registrationCode: generateRegistrationCode() } })).id;
});

afterAll(async () => {
  await prisma.notification.deleteMany({ where: { companyId } });
  await prisma.auditLog.deleteMany({ where: { companyId } });
  await prisma.project.deleteMany({ where: { id: projectId } });
  await prisma.user.deleteMany({ where: { id: { in: [adminId, managerId] } } });
  await prisma.company.deleteMany({ where: { id: companyId } });
  await prisma.$disconnect();
});

beforeEach(async () => {
  authMock.mockReset();
  revalidatePathMock.mockReset();
  await prisma.notification.deleteMany({ where: { companyId } });
  await prisma.user.updateMany({ where: { companyId }, data: { mutedEventKeys: [] } });
});

function fdMulti(entries: Record<string, string | string[]>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) {
    if (Array.isArray(v)) v.forEach((x) => f.append(k, x));
    else f.set(k, v);
  }
  return f;
}

const countFor = (userId: string, eventKey: string) =>
  prisma.notification.count({ where: { userId, eventKey } });

describe("notification muting", () => {
  it("lists only real event keys, and never the ones that need action", () => {
    for (const k of MUTABLE_EVENT_KEYS) expect(EVENT_KEYS).toContain(k);
    for (const k of ["request.created", "alert.created", "informe.failed", "informe.ready", "user.archived"]) {
      expect(MUTABLE_EVENT_KEYS as readonly string[]).not.toContain(k);
    }
  });

  it("skips a recipient who muted the event", async () => {
    await prisma.user.update({ where: { id: managerId }, data: { mutedEventKeys: ["partida.completed"] } });
    await notifyEvent({ key: "partida.completed", companyId, actorId: adminId, projectId, title: "x" });
    expect(await countFor(managerId, "partida.completed")).toBe(0);
  });

  it("still delivers to recipients who did not mute it", async () => {
    await prisma.user.update({ where: { id: managerId }, data: { mutedEventKeys: ["partida.completed"] } });
    await notifyEvent({ key: "partida.completed", companyId, actorId: managerId, projectId, title: "x", includeActor: true });
    expect(await countFor(adminId, "partida.completed")).toBe(1);
    expect(await countFor(managerId, "partida.completed")).toBe(0);
  });

  it("still delivers a CRITICAL event of a muted key", async () => {
    await prisma.user.update({ where: { id: managerId }, data: { mutedEventKeys: ["partida.completed"] } });
    await notifyEvent({ key: "partida.completed", companyId, actorId: adminId, projectId, title: "x", severity: "CRITICAL" });
    expect(await countFor(managerId, "partida.completed")).toBe(1);
  });

  it("applies muting to explicit recipients too", async () => {
    await prisma.user.update({ where: { id: managerId }, data: { mutedEventKeys: ["request.resolved"] } });
    await notifyEvent({ key: "request.resolved", companyId, actorId: adminId, projectId, title: "x", recipientIds: [managerId] });
    expect(await countFor(managerId, "request.resolved")).toBe(0);
  });

  it("ignores a stored key that is not mutable", async () => {
    // A stale or hand-edited row must not silence an event that needs action.
    await prisma.user.update({ where: { id: managerId }, data: { mutedEventKeys: ["user.archived", "request.created"] } });
    await notifyEvent({ key: "user.archived", companyId, actorId: adminId, title: "x", recipientIds: [managerId] });
    expect(await countFor(managerId, "user.archived")).toBe(1);
  });

  it("updateNotificationPrefs keeps only mutable keys", async () => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    await updateNotificationPrefs(fdMulti({ muted: ["partida.created", "user.archived", "alert.created", "bogus"] }));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: managerId } })).mutedEventKeys).toEqual(["partida.created"]);
    const audit = await prisma.auditLog.findFirst({ where: { companyId, actorId: managerId, action: "user.notification_prefs_update" } });
    expect(audit?.targetId).toBe(managerId);
  });

  it("updateNotificationPrefs only touches the signed-in user", async () => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    await updateNotificationPrefs(fdMulti({ userId: adminId, muted: ["block.created"] }));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: adminId } })).mutedEventKeys).toEqual([]);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: managerId } })).mutedEventKeys).toEqual(["block.created"]);
  });

  it("updateNotificationPrefs with nothing checked unmutes everything", async () => {
    await prisma.user.update({ where: { id: managerId }, data: { mutedEventKeys: ["block.created"] } });
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    await updateNotificationPrefs(fdMulti({}));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: managerId } })).mutedEventKeys).toEqual([]);
  });
});
