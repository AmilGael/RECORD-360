import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { generateRegistrationCode } from "@/lib/project/registration-code";
import { buildInformeSystem, buildInformeUserMessage } from "@/lib/informes/prompt";
import type { ReportData } from "@/lib/report/data";

// R-22 (owner decision 3B): new AI report text is written in the requester's
// language. The model does not change and stored reports are not regenerated.

const authMock = vi.hoisted(() => vi.fn());
const generateMock = vi.hoisted(() => vi.fn());
const langMock = vi.hoisted(() => ({ value: "es" }));
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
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
  afterAll(async () => {
    delete process.env.ANTHROPIC_API_KEY;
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

  it("retrying in the other language still works when that language already has a report", async () => {
    generateMock.mockReset().mockResolvedValue("# Executive Summary\nOk.");
    await ask("en", "both exist");
    const failed = await failedInforme("es", "both exist");
    generateMock.mockResolvedValue("# Executive Summary\nSecond.");
    expect(await retry("en", failed.id)).toMatchObject({ ok: true });
    expect(generateMock.mock.calls.at(-1)![0]).toContain("Write the whole report in English");
  });
});
