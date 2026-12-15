import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import { generateRegistrationCode } from "@/lib/project/registration-code";

const authMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
// A storage double holds both requests after the initial dedupe lookup.
const blobs = new Set<string>();
let uploadBarrier: (() => Promise<void>) | undefined;
vi.mock("@/lib/storage", () => ({ storage: {
  async put() {
    const key = `${randomUUID()}.png`;
    blobs.add(key);
    await uploadBarrier?.();
    return { key, url: `/api/media/${key}` };
  },
  async remove(key: string) { blobs.delete(key); },
} }));
import { POST } from "@/app/api/offline/registros/route";
import { makeFixtureFile } from "./helpers/fixtures";

let companyId = "", userId = "", otherCo = "", otherUser = "", projectId = "", partidaId = "";
beforeAll(async () => {
  const s = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  companyId = (await prisma.company.create({ data: { name: `Sync Co ${s}` } })).id;
  userId = (await prisma.user.create({ data: { email: `s-${s}@x.do`, name: "S", role: "ADMIN", companyId, passwordHash: "x" } })).id;
  otherCo = (await prisma.company.create({ data: { name: `Other ${s}` } })).id;
  otherUser = (await prisma.user.create({ data: { email: `x-${s}@x.do`, name: "X", role: "ADMIN", companyId: otherCo, passwordHash: "x" } })).id;
  projectId = (await prisma.project.create({ data: { companyId, name: `Sync P ${s}`, registrationCode: generateRegistrationCode() } })).id;
  partidaId = (await prisma.partida.create({ data: { projectId, name: "sync" } })).id;
});
afterAll(async () => {
  await prisma.registro.deleteMany({ where: { partidaId } });
  await prisma.partida.deleteMany({ where: { id: partidaId } });
  await prisma.project.deleteMany({ where: { id: projectId } });
  await prisma.user.deleteMany({ where: { id: { in: [userId, otherUser] } } });
  await prisma.company.deleteMany({ where: { id: { in: [companyId, otherCo] } } });
  await prisma.$disconnect();
});
beforeEach(() => authMock.mockReset());

function req(fields: Record<string, string>, photo?: File) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  if (photo) fd.set("photos", photo);
  return new Request("http://localhost/api/offline/registros", { method: "POST", body: fd });
}
const asUser = () => authMock.mockResolvedValue({ user: { id: userId, companyId, role: "ADMIN" } });

describe("POST /api/offline/registros", () => {
  it("401 when unauthenticated", async () => {
    authMock.mockResolvedValue(null);
    const res = await POST(req({ partidaId, idempotencyKey: "k1", text: "x" }));
    expect(res.status).toBe(401);
  });
  it("404 when the partida is not in the caller's tenant/access", async () => {
    authMock.mockResolvedValue({ user: { id: otherUser, companyId: otherCo, role: "ADMIN" } });
    const res = await POST(req({ partidaId, idempotencyKey: "k2", text: "x" }));
    expect(res.status).toBe(404);
  });
  it("creates a registro with idempotencyKey + clientCapturedAt", async () => {
    asUser();
    const res = await POST(req({ partidaId, idempotencyKey: "k3", text: "hola", clientCapturedAt: "2026-06-01T14:03:00.000Z" }));
    expect(res.status).toBe(200);
    const rec = await prisma.registro.findFirst({ where: { idempotencyKey: "k3" } });
    expect(rec?.text).toBe("hola");
    expect(rec?.clientCapturedAt?.toISOString()).toBe("2026-06-01T14:03:00.000Z");
  });
  it("rejects past-dated reminderDueAt values on the offline API when no clientCapturedAt anchors it", async () => {
    asUser();
    const res = await POST(req({
      partidaId,
      idempotencyKey: "k-reminder",
      text: "reminder",
      reminderDueAt: "2026-06-01T14:03:00.000Z",
    }));
    expect(res.status).toBe(400);
    expect((await res.json()).errorCode).toBe("reminder_future");
  });
  it("accepts a now-past reminderDueAt that was still valid at clientCapturedAt (R3 WS10 offline policy)", async () => {
    asUser();
    // Captured at 2026-06-01T14:00:00Z with a reminder 3 minutes later — valid
    // at capture time, but both are long past "now" by the time this test runs.
    const res = await POST(req({
      partidaId,
      idempotencyKey: "k-reminder-offline",
      text: "reminder offline",
      clientCapturedAt: "2026-06-01T14:00:00.000Z",
      reminderDueAt: "2026-06-01T14:03:00.000Z",
    }));
    expect(res.status).toBe(200);
    const rec = await prisma.registro.findFirst({ where: { idempotencyKey: "k-reminder-offline" } });
    expect(rec?.reminderDueAt?.toISOString()).toBe("2026-06-01T14:03:00.000Z");
  });
  it("still rejects an offline reminderDueAt that was ALREADY past clientCapturedAt - 60s", async () => {
    asUser();
    const res = await POST(req({
      partidaId,
      idempotencyKey: "k-reminder-bad-offline",
      text: "reminder bad offline",
      clientCapturedAt: "2026-06-01T14:00:00.000Z",
      reminderDueAt: "2026-06-01T13:00:00.000Z",
    }));
    expect(res.status).toBe(400);
    expect((await res.json()).errorCode).toBe("reminder_future");
  });
  it("acknowledges concurrent replays with the winning receipt and removes the losing blob", async () => {
    asUser();
    const fields = { partidaId, idempotencyKey: "k-concurrent", text: "record once" };
    const photo = makeFixtureFile("proof.png", "image/png");
    const gate = Promise.withResolvers<void>();
    let uploads = 0;
    uploadBarrier = () => {
      if (++uploads === 2) gate.resolve();
      return gate.promise;
    };
    try {
      const responses = await Promise.all([POST(req(fields, photo)), POST(req(fields, photo))]);
      expect(responses.map((res) => res.status)).toEqual([200, 200]);
      const receipts = await Promise.all(responses.map((res) => res.json()));
      const rows = await prisma.registro.findMany({
        where: { partidaId, idempotencyKey: fields.idempotencyKey }, include: { attachments: true },
      });
      expect(rows).toHaveLength(1);
      const [record] = rows;
      expect(receipts).toEqual(expect.arrayContaining([{ id: record.id }, { id: record.id, deduped: true }]));
      expect(record.attachments).toHaveLength(1);
      expect([...blobs].map((key) => `/api/media/${key}`)).toEqual([record.attachments[0].url]);
    } finally {
      uploadBarrier = undefined;
      blobs.clear();
    }
  });

  it("cleans up uploaded attachments when appendRegistro fails with a non-idempotency error", async () => {
    asUser();
    const appendMod = await import("@/lib/registro/append");
    const spy = vi.spyOn(appendMod, "appendRegistro").mockRejectedValueOnce(new Error("boom"));
    const photo = makeFixtureFile("orphan.png", "image/png");
    try {
      const res = await POST(req({ partidaId, idempotencyKey: "k-fail-cleanup", text: "fails" }, photo));
      expect(res.status).toBe(500);
      expect(blobs.size).toBe(0);
    } finally {
      spy.mockRestore();
      blobs.clear();
    }
  });

  it("is idempotent: same key twice → one row, returns existing id", async () => {
    asUser();
    const a = await POST(req({ partidaId, idempotencyKey: "k4", text: "once" }));
    const b = await POST(req({ partidaId, idempotencyKey: "k4", text: "once" }));
    expect(a.status).toBe(200); expect(b.status).toBe(200);
    expect(await prisma.registro.count({ where: { idempotencyKey: "k4" } })).toBe(1);
  });
});
