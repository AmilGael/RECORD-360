import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { generateRegistrationCode } from "@/lib/project/registration-code";
import { dictionaries } from "@/i18n/dictionaries";

const authMock = vi.hoisted(() => vi.fn());
const revalidatePathMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));

import { logRegistro } from "@/app/actions/registro";
import { verifyPartidaChain } from "@/app/actions/verify";
import { POST as offlinePost } from "@/app/api/offline/registros/route";
import { appendRegistro } from "@/lib/registro/append";

let companyId = "";
let userId = "";
let projectId = "";
let partidaId = "";

beforeAll(async () => {
  const s = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  companyId = (await prisma.company.create({ data: { name: `GPS Co ${s}` } })).id;
  userId = (await prisma.user.create({
    data: { email: `gps-${s}@x.do`, name: "GPS User", role: "ADMIN", companyId, passwordHash: "x" },
  })).id;
  projectId = (await prisma.project.create({
    data: { companyId, name: `GPS Obra ${s}`, registrationCode: generateRegistrationCode() },
  })).id;
  partidaId = (await prisma.partida.create({ data: { projectId, name: "GPS Partida" } })).id;
});

afterAll(async () => {
  await prisma.registro.deleteMany({ where: { partidaId } });
  await prisma.partida.deleteMany({ where: { id: partidaId } });
  await prisma.project.deleteMany({ where: { id: projectId } });
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.company.deleteMany({ where: { id: companyId } });
  await prisma.$disconnect();
});

beforeEach(() => {
  authMock.mockReset();
  revalidatePathMock.mockReset();
  authMock.mockResolvedValue({ user: { id: userId, companyId, role: "ADMIN" } });
});

function fd(entries: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.set(k, v);
  return f;
}

describe("GPS rounding & validation round-trip", () => {
  it("keeps verifyPartidaChain ok across 7-decimal midpoint coordinates via logRegistro, offline API, and appendRegistro", async () => {
    // 7-decimal midpoint values where JS IEEE-754 toFixed(6) and Postgres Decimal(9,6) can diverge if not pre-rounded.
    const r1 = await logRegistro(null, fd({
      partidaId,
      text: "online midpoint",
      gpsLat: "18.1234565",
      gpsLng: "-69.9876545",
    }));
    expect(r1).toEqual({ ok: true });

    const offlineFd = fd({
      partidaId,
      idempotencyKey: `gps-mid-${Date.now()}`,
      text: "offline midpoint",
      gpsLat: "18.0000015",
      gpsLng: "-69.0000025",
    });
    const r2 = await offlinePost(new Request("http://localhost/api/offline/registros", { method: "POST", body: offlineFd }));
    expect(r2.status).toBe(200);

    await appendRegistro({
      partidaId,
      authorId: userId,
      category: null,
      text: "direct midpoint",
      progressPct: null,
      gpsLat: 18.4861005,
      gpsLng: -69.9312005,
      locationId: null,
      attachments: [],
    });

    const verified = await verifyPartidaChain(null, fd({ partidaId }));
    expect(verified).toEqual({ status: "ok", count: 3 });
  });

  it("rejects invalid, one-sided, and out-of-range GPS coordinates in logRegistro and offline API", async () => {
    const cases: Array<Record<string, string>> = [
      { gpsLat: "18.5", gpsLng: "" },
      { gpsLat: "", gpsLng: "-69.9" },
      { gpsLat: "NaN", gpsLng: "0" },
      { gpsLat: "91", gpsLng: "0" },
      { gpsLat: "0", gpsLng: "181" },
      { gpsLat: "Infinity", gpsLng: "0" },
    ];
    for (const gps of cases) {
      const res = await logRegistro(null, fd({ partidaId, text: "bad gps", ...gps }));
      expect(res).toEqual({ ok: false, error: dictionaries.es.serverErrors.gpsInvalid });

      const offFd = fd({ partidaId, idempotencyKey: `bad-gps-${Math.random()}`, text: "bad gps", ...gps });
      const offRes = await offlinePost(new Request("http://localhost/api/offline/registros", { method: "POST", body: offFd }));
      expect(offRes.status).toBe(400);
      expect((await offRes.json()).errorCode).toBe("gps_invalid");
    }
  });

  it("rejects a fully empty registro and text over 5000 chars in logRegistro", async () => {
    const empty = await logRegistro(null, fd({ partidaId, text: "   " }));
    expect(empty).toEqual({ ok: false, error: dictionaries.es.serverErrors.registroEmpty });

    const tooLong = await logRegistro(null, fd({ partidaId, text: "a".repeat(5001) }));
    expect(tooLong).toEqual({ ok: false, error: dictionaries.es.serverErrors.textTooLong });
  });
});
