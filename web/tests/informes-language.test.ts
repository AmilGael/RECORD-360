import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { generateRegistrationCode } from "@/lib/project/registration-code";
import { rateLimitReset } from "@/lib/auth/rate-limit";
import { buildInformeSystem, buildInformeUserMessage } from "@/lib/informes/prompt";
import { projectTabHref } from "@/lib/project/tabs";
import { dictionaries } from "@/i18n/dictionaries";
import type { ReportData } from "@/lib/report/data";

// R-22 (owner decision 3B): new AI report text is written in the requester's
// language. The model does not change and stored reports are not regenerated.

const authMock = vi.hoisted(() => vi.fn());
const generateMock = vi.hoisted(() => vi.fn());
const langMock = vi.hoisted(() => ({ value: "es" }));
const revalidatePathMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "r360_lang" ? { value: langMock.value } : undefined) }),
}));
vi.mock("@/lib/report/seal", () => ({ loadCompanySealPng: vi.fn(async () => Buffer.from("seal")) }));
vi.mock("@/lib/informes/client", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/informes/client")>()),
  generateInformeContent: generateMock,
}));

import { createInforme, retryInforme } from "@/app/actions/informes";

const data: ReportData = {
  project: { id: "p", name: "Torre Bavaro", registrationCode: "RPH-0001", companyName: "Constructora" },
  scope: { type: "segment", name: "Sala" },
  from: new Date("2026-02-01T04:00:00.000Z"),
  to: null,
  partidas: [{ name: "Muros", progressPct: 40, segmentName: "Sala" }],
  registros: [{
    serverCreatedAt: new Date("2026-02-03T14:00:00.000Z"), authorName: "Ana", partidaName: "Muros", category: "PROCESOS",
    locationLabel: null, gpsLat: null, gpsLng: null, text: "Vaciado completado", hash: "h", attachmentCount: 2,
  }],
  cambios: [{ code: "SC-1", title: "Refuerzo extra", status: "OPEN", createdAt: new Date(), resolutionNote: null }],
};

describe("informe prompt language", () => {
  it("stays Spanish by default", () => {
    expect(buildInformeSystem("OWNER")).toBe(buildInformeSystem("OWNER", "es"));
    expect(buildInformeSystem("OWNER")).toContain("Redactas informes en espanol");
    expect(buildInformeUserMessage(data, "x")).toBe(buildInformeUserMessage(data, "x", "es"));
    expect(buildInformeUserMessage(data, "x")).toContain("ALCANCE: Bloque: Sala");
  });

  it.each([
    ["OWNER", "# Decisions Required", "Owner"],
    ["SENIOR_MANAGEMENT", "# Delivery Risk", "Senior management"],
    ["PERSONAL_FEEDBACK", "# Individual Contributions", "Personal feedback"],
  ] as const)("asks for the whole %s report in English", (archetype, section, audience) => {
    const s = buildInformeSystem(archetype, "en");
    expect(s).toContain("Write the whole report in English");
    expect(s).toContain("# Executive Summary");
    expect(s).toContain(section);
    expect(s).toContain(`REPORT AUDIENCE: ${audience}`);
    // The same ground rules as in Spanish.
    expect(s).toContain("never invent");
    expect(s).toContain("900 words");
    expect(s).toContain("No activity to report for the period.");
    expect(s).toContain("NEVER refuse");
    expect(s).toMatch(/names .*exactly as written/i);
    expect(s).not.toMatch(/espanol|Resumen Ejecutivo|Sin novedades/);
  });

  it("labels the data in English and leaves what people wrote alone", () => {
    const m = buildInformeUserMessage(data, "Resumen para el cliente", "en");
    for (const line of ["SITE: Torre Bavaro (RPH-0001)", "SCOPE: Block: Sala", "PERIOD: 2026-02-01 to today",
      "Times are Dominican Republic time (UTC-4)", "Ana @ Muros [Processes]: Vaciado completado (2 attachments)",
      "SC-1 Refuerzo extra [Open]", "Resumen para el cliente"]) {
      expect(m, line).toContain(line);
    }
    expect(m).not.toMatch(/OBRA:|ALCANCE:|adjuntos|PROCESOS/);
  });
});

describe("informe actions in the requester's language", () => {
  let companyId = "", userId = "", projectId = "";
  beforeAll(async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    const s = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    companyId = (await prisma.company.create({ data: { name: `Lang Co ${s}`, sealKey: "seal.png" } })).id;
    userId = (await prisma.user.create({ data: { email: `lang-${s}@x.do`, name: "Lang", role: "MANAGER", companyId, passwordHash: "x", signatureKey: "f.png" } })).id;
    projectId = (await prisma.project.create({ data: { companyId, name: `Lang ${s}`, registrationCode: generateRegistrationCode() } })).id;
    authMock.mockResolvedValue({ user: { id: userId, companyId, role: "MANAGER" } });
  });
  beforeEach(async () => {
    await Promise.all([
      rateLimitReset(`informe:user:${userId}`),
      rateLimitReset(`informe:company:${companyId}`),
    ]);
  });
  afterAll(async () => {
    delete process.env.ANTHROPIC_API_KEY;
    await Promise.all([
      rateLimitReset(`informe:user:${userId}`),
      rateLimitReset(`informe:company:${companyId}`),
    ]);
    await prisma.notification.deleteMany({ where: { companyId } });
    await prisma.informe.deleteMany({ where: { projectId } });
    await prisma.project.delete({ where: { id: projectId } });
    await prisma.user.delete({ where: { id: userId } });
    await prisma.company.delete({ where: { id: companyId } });
  });

  const ask = (lang: "es" | "en", brief: string) => {
    langMock.value = lang;
    const f = new FormData();
    for (const [k, v] of Object.entries({ scopeType: "project", scopeId: projectId, brief, archetype: "OWNER" })) f.set(k, v);
    return createInforme(null, f);
  };

  it("writes in English for an English requester, and the same request in Spanish is its own report", async () => {
    generateMock.mockReset().mockResolvedValue("# Executive Summary\nFine.");
    const en = await ask("en", "monthly");
    expect(generateMock.mock.calls[0][0]).toContain("Write the whole report in English");
    expect(generateMock.mock.calls[0][1]).toContain("SCOPE: Entire site");

    // Asking again in English reuses it; in Spanish it is written anew.
    expect(await ask("en", "monthly")).toMatchObject({ informeId: (en as { informeId: string }).informeId });
    expect(generateMock).toHaveBeenCalledTimes(1);
    generateMock.mockResolvedValue("# Resumen Ejecutivo\nBien.");
    const es = await ask("es", "monthly");
    expect((es as { informeId: string }).informeId).not.toBe((en as { informeId: string }).informeId);
    expect(generateMock.mock.calls[1][0]).toContain("Redactas informes en espanol");
    // The English one is untouched.
    const stored = await prisma.informe.findUniqueOrThrow({ where: { id: (en as { informeId: string }).informeId } });
    expect(stored.contentMd).toBe("# Executive Summary\nFine.");
  });

  async function failedInforme(lang: "es" | "en", brief: string) {
    generateMock.mockReset().mockRejectedValueOnce(new Error("boom"));
    await ask(lang, brief);
    return prisma.informe.findFirstOrThrow({ where: { projectId, brief, status: "FAILED" } });
  }

  const retry = (lang: "es" | "en", informeId: string) => {
    langMock.value = lang;
    const f = new FormData();
    f.set("informeId", informeId);
    return retryInforme(null, f);
  };

  it("retries in the language the requester uses now, under that language's key", async () => {
    const failed = await failedInforme("es", "retry across languages");
    generateMock.mockResolvedValue("# Executive Summary\nRetried.");
    const res = await retry("en", failed.id);
    expect(res).toMatchObject({ ok: true });
    expect(generateMock.mock.calls.at(-1)![0]).toContain("Write the whole report in English");
    // The English form now finds it; the Spanish form does not return it.
    generateMock.mockClear();
    expect(await ask("en", "retry across languages")).toMatchObject({ informeId: (res as { informeId: string }).informeId });
    expect(generateMock).not.toHaveBeenCalled();
    generateMock.mockResolvedValue("# Resumen Ejecutivo\nNuevo.");
    const es = await ask("es", "retry across languages");
    expect((es as { informeId: string }).informeId).not.toBe((res as { informeId: string }).informeId);
    expect(generateMock).toHaveBeenCalledTimes(1);
  });

  /** An English report and a failed Spanish one for the same request. */
  async function englishAndFailedSpanish(brief: string) {
    generateMock.mockReset().mockResolvedValue("# Executive Summary\nOk.");
    const en = (await ask("en", brief)) as { informeId: string };
    const english = await prisma.informe.findUniqueOrThrow({ where: { id: en.informeId } });
    const failed = await failedInforme("es", brief);
    generateMock.mockClear();
    return { english, failed };
  }
  const rows = (brief: string) => prisma.informe.count({ where: { projectId, brief } });
  const row = (id: string) => prisma.informe.findUniqueOrThrow({ where: { id } });

  it("hands back the report the other language already has instead of generating it again", async () => {
    const { english, failed } = await englishAndFailedSpanish("both exist");
    revalidatePathMock.mockClear();
    expect(await retry("en", failed.id)).toEqual({ ok: true, informeId: english.id, status: "READY", notice: dictionaries.en.informes.alreadyHasLanguage });
    expect(generateMock).not.toHaveBeenCalled();
    expect(await rows("both exist")).toBe(2);
    // The history is reloaded, so the report that answered is on screen.
    expect(revalidatePathMock).toHaveBeenCalledWith(projectTabHref(projectId, "informes"));
    // The Spanish attempt is left as it was, still the one its form finds.
    expect((await row(failed.id)).idempotencyKey).toBe(failed.idempotencyKey);
  });

  it("hands back the other language's report while it is still being written", async () => {
    const { english, failed } = await englishAndFailedSpanish("still writing");
    await prisma.informe.update({ where: { id: english.id }, data: { status: "PENDING", startedAt: new Date() } });
    expect(await retry("en", failed.id)).toEqual({ ok: true, informeId: english.id, status: "PENDING", notice: dictionaries.en.informes.alreadyHasLanguage });
    expect(generateMock).not.toHaveBeenCalled();
    expect((await row(failed.id)).idempotencyKey).toBe(failed.idempotencyKey);
  });

  it.each([
    ["failed", { status: "FAILED" as const }],
    ["was abandoned mid generation", { status: "PENDING" as const, startedAt: new Date("2026-01-01T00:00:00Z") }],
  ])("generates once, under that key, when the other language's report %s", async (what, data) => {
    const brief = `other ${what}`;
    const { english, failed } = await englishAndFailedSpanish(brief);
    await prisma.informe.update({ where: { id: english.id }, data });
    generateMock.mockResolvedValue("# Executive Summary\nAgain.");
    const res = (await retry("en", failed.id)) as { informeId: string };
    expect(res).toMatchObject({ ok: true, status: "READY" });
    expect(generateMock).toHaveBeenCalledTimes(1);
    expect((await row(res.informeId)).idempotencyKey).toBe(english.idempotencyKey);
    // Asking in English, or pressing retry on the old row again, reuses it.
    expect(await ask("en", brief)).toMatchObject({ informeId: res.informeId });
    expect(await retry("en", failed.id)).toMatchObject({ informeId: res.informeId });
    expect(generateMock).toHaveBeenCalledTimes(1);
  });

  it("returns the winner when the other language's key is taken between the lookup and the create", async () => {
    const { english, failed } = await englishAndFailedSpanish("lost race");
    await prisma.informe.update({ where: { id: english.id }, data: { idempotencyKey: null } });
    const transaction = prisma.$transaction.bind(prisma) as (...args: unknown[]) => Promise<unknown>;
    const spy = vi.spyOn(prisma, "$transaction").mockImplementationOnce((async (...args: unknown[]) => {
      await prisma.informe.update({ where: { id: english.id }, data: { idempotencyKey: english.idempotencyKey } });
      return transaction(...args);
    }) as never);
    try {
      expect(await retry("en", failed.id)).toEqual({ ok: true, informeId: english.id, status: "READY", notice: dictionaries.en.informes.alreadyHasLanguage });
    } finally {
      spy.mockRestore();
    }
    expect(generateMock).not.toHaveBeenCalled();
    // The rolled back attempt did not strip the Spanish key.
    expect((await row(failed.id)).idempotencyKey).toBe(failed.idempotencyKey);
  });
});
