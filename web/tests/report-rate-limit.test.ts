import { afterAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";

const sessionMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/session", () => ({ requireFreshSession: sessionMock }));
vi.mock("@/lib/storage", () => ({ storage: { put: vi.fn(), get: vi.fn() } }));

import { GET as projectReport } from "@/app/api/projects/[id]/report/route";
import { GET as partidaReport } from "@/app/api/partidas/[id]/report/route";
import { GET as segmentReport } from "@/app/api/segments/[id]/report/route";
import { GET as informePdf } from "@/app/api/informes/[id]/pdf/route";
import { PDF_MAX_PER_HOUR, pdfRateLimitResponse } from "@/lib/report/rate-limit";

const s = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const busyUser = `pdf-busy-${s}`;
const freshUser = `pdf-fresh-${s}`;

afterAll(async () => {
  await prisma.loginAttempt.deleteMany({ where: { key: { in: [`pdf:user:${busyUser}`, `pdf:user:${freshUser}`] } } });
});

function call(fn: typeof projectReport, id: string) {
  return fn(new Request("http://test/x"), { params: Promise.resolve({ id }) });
}

describe("PDF route rate limit", () => {
  it("allows 30 PDFs per hour per user, then refuses with 429", async () => {
    for (let i = 0; i < PDF_MAX_PER_HOUR; i++) {
      expect(await pdfRateLimitResponse(busyUser)).toBeNull();
    }
    const res = await pdfRateLimitResponse(busyUser);
    expect(res?.status).toBe(429);
    expect(await res?.text()).toMatch(/Demasiados intentos/);
  });

  it.each([
    ["project report", projectReport],
    ["partida report", partidaReport],
    ["segment report", segmentReport],
    ["informe pdf", informePdf],
  ] as const)("%s returns 429 once the user's PDF budget is spent", async (_name, route) => {
    sessionMock.mockResolvedValue({ id: busyUser, companyId: "c", role: "MANAGER", name: "Busy", email: "b@x.do" });
    const res = await call(route, "missing-id");
    expect(res.status).toBe(429);
  });

  it("does not limit a user with budget left", async () => {
    sessionMock.mockResolvedValue({ id: freshUser, companyId: "c", role: "MANAGER", name: "Fresh", email: "f@x.do" });
    const res = await call(projectReport, "missing-id");
    expect(res.status).not.toBe(429);
  });
});
