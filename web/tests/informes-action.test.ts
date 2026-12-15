import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import { prisma } from "@/lib/db";
import { generateRegistrationCode } from "@/lib/project/registration-code";
import { rateLimitReset } from "@/lib/auth/rate-limit";

const authMock = vi.hoisted(() => vi.fn());
const generateMock = vi.hoisted(() => vi.fn());
const loadSealMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/report/seal", () => ({ loadCompanySealPng: loadSealMock }));
// Keep the real module's other exports (isCreditExhaustedError) — only the
// network call is stubbed.
vi.mock("@/lib/informes/client", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/informes/client")>()),
  INFORME_MODEL: "claude-sonnet-5-5",
  generateInformeContent: generateMock,
}));

import { createInforme, retryInforme } from "@/app/actions/informes";
import { expireInformes, finishInforme } from "@/lib/informes/lifecycle";

let companyId = "", outCompanyId = "", managerId = "", noFirmaId = "", outsiderId = "", projectId = "";

function fd(obj: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(obj)) f.set(k, v);
  return f;
}

beforeAll(async () => {
  process.env.ANTHROPIC_API_KEY = "test-key";
  loadSealMock.mockResolvedValue(Buffer.from("seal"));
  const s = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  companyId = (await prisma.company.create({ data: { name: `Inf Co ${s}`, sealKey: "seal-inf.png" } })).id;
  outCompanyId = (await prisma.company.create({ data: { name: `Inf Out ${s}` } })).id;
  managerId = (await prisma.user.create({ data: { email: `mgr-${s}@x.do`, name: "Mgr Inf", role: "MANAGER", companyId, passwordHash: "x", signatureKey: "firma-inf.png" } })).id;
  noFirmaId = (await prisma.user.create({ data: { email: `nf-${s}@x.do`, name: "Sin Firma", role: "ADMIN", companyId, passwordHash: "x" } })).id;
  outsiderId = (await prisma.user.create({ data: { email: `out-${s}@x.do`, name: "Out", role: "MANAGER", companyId: outCompanyId, passwordHash: "x" } })).id;
  projectId = (await prisma.project.create({ data: { companyId, name: `Inf Obra ${s}`, registrationCode: generateRegistrationCode() } })).id;
});

beforeEach(async () => {
  await Promise.all([
    rateLimitReset(`informe:user:${managerId}`),
    rateLimitReset(`informe:company:${companyId}`),
  ]);
});

afterAll(async () => {
  delete process.env.ANTHROPIC_API_KEY;
  await Promise.all([
    rateLimitReset(`informe:user:${managerId}`),
    rateLimitReset(`informe:company:${companyId}`),
  ]);
  await prisma.notification.deleteMany({ where: { companyId } });
  await prisma.informe.deleteMany({ where: { projectId } });
  await prisma.project.deleteMany({ where: { companyId } });
  await prisma.user.deleteMany({ where: { companyId: { in: [companyId, outCompanyId] } } });
  await prisma.company.deleteMany({ where: { id: { in: [companyId, outCompanyId] } } });
});

describe("createInforme", () => {
  it("persists a generated informe (with its archetype) and returns its id", async () => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    generateMock.mockResolvedValue("# Resumen Ejecutivo\nTodo bien.");
    const res = await createInforme(null, fd({ projectId, scopeType: "project", scopeId: projectId, brief: "Informe mensual para el cliente", archetype: "OWNER" }));
    expect(res).toMatchObject({ ok: true });
    const informe = await prisma.informe.findFirstOrThrow({ where: { projectId } });
    expect(informe.contentMd).toContain("Resumen Ejecutivo");
    expect(informe.model).toBe("claude-sonnet-5-5");
    expect(informe.requestedById).toBe(managerId);
    expect(informe.archetype).toBe("OWNER");
    // The signer is kept as they were when the informe was made.
    expect(informe.requesterName).toBe("Mgr Inf");
    expect(informe.requesterSignatureKey).toBe("firma-inf.png");
  });
  it("fails with a firma-specific error when the requester has no signature", async () => {
    authMock.mockResolvedValue({ user: { id: noFirmaId, companyId, role: "ADMIN" } });
    const res = await createInforme(null, fd({ projectId, scopeType: "project", scopeId: projectId, brief: "x", archetype: "OWNER" }));
    expect(res).toMatchObject({ ok: false, missingFirma: true });
  });
  it("does not call Anthropic or persist an informe when the company seal is missing", async () => {
    generateMock.mockClear();
    loadSealMock.mockResolvedValueOnce(null);
    try {
      authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
      const res = await createInforme(null, fd({
        projectId,
        scopeType: "project",
        scopeId: projectId,
        brief: "sin sello",
        archetype: "OWNER",
      }));
      expect(res).toMatchObject({ ok: false, missingSeal: true });
      expect(generateMock).not.toHaveBeenCalled();
      expect(await prisma.informe.count({ where: { projectId, brief: "sin sello" } })).toBe(0);
    } finally {
      loadSealMock.mockResolvedValue(Buffer.from("seal"));
    }
  });
  it("requires a brief", async () => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    const res = await createInforme(null, fd({ projectId, scopeType: "project", scopeId: projectId, brief: "  ", archetype: "OWNER" }));
    expect(res).toMatchObject({ ok: false });
    expect((res as { error?: string }).error).toMatch(/describe/i);
  });
  it("requires an archetype (no default/preselect) — missing", async () => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    const res = await createInforme(null, fd({ projectId, scopeType: "project", scopeId: projectId, brief: "x" }));
    expect(res).toMatchObject({ ok: false });
    expect((res as { error?: string }).error).toMatch(/audiencia/i);
  });
  it("rejects an invalid/unknown archetype value", async () => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    const res = await createInforme(null, fd({ projectId, scopeType: "project", scopeId: projectId, brief: "x", archetype: "NOT_A_REAL_ARCHETYPE" }));
    expect(res).toMatchObject({ ok: false });
    expect((res as { error?: string }).error).toMatch(/audiencia/i);
  });
  it.each(["OWNER", "SENIOR_MANAGEMENT", "PERSONAL_FEEDBACK"])("accepts and persists archetype %s", async (archetype) => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    generateMock.mockResolvedValue(`# Resumen Ejecutivo\n${archetype}.`);
    const res = await createInforme(null, fd({ projectId, scopeType: "project", scopeId: projectId, brief: `Informe ${archetype}`, archetype }));
    expect(res).toMatchObject({ ok: true });
    const informeId = (res as { informeId: string }).informeId;
    const informe = await prisma.informe.findUniqueOrThrow({ where: { id: informeId } });
    expect(informe.archetype).toBe(archetype);
  });
  it("cross-tenant project is rejected", async () => {
    authMock.mockResolvedValue({ user: { id: outsiderId, companyId: outCompanyId, role: "MANAGER" } });
    const res = await createInforme(null, fd({ projectId, scopeType: "project", scopeId: projectId, brief: "x", archetype: "OWNER" }));
    expect(res).toMatchObject({ ok: false });
  });
  it("deduplicates a resubmitted identical request: one row, one paid generation (M2)", async () => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    generateMock.mockClear();
    generateMock.mockResolvedValue("# Resumen Ejecutivo\nIdempotente.");
    const form = () => fd({ projectId, scopeType: "project", scopeId: projectId, brief: "idempotente", archetype: "OWNER" });

    const first = await createInforme(null, form());
    const second = await createInforme(null, form());

    expect(first).toMatchObject({ ok: true });
    expect(second).toMatchObject({ ok: true });
    // Same informe returned, not a second one.
    expect((second as { informeId: string }).informeId).toBe((first as { informeId: string }).informeId);
    expect(await prisma.informe.count({ where: { projectId, brief: "idempotente" } })).toBe(1);
    // The second submission must not have cost another Anthropic call.
    expect(generateMock).toHaveBeenCalledTimes(1);
  });
  it("a genuinely different brief still generates its own informe", async () => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    generateMock.mockResolvedValue("# Resumen Ejecutivo\nOtro.");
    const a = await createInforme(null, fd({ projectId, scopeType: "project", scopeId: projectId, brief: "distinto-a", archetype: "OWNER" }));
    const b = await createInforme(null, fd({ projectId, scopeType: "project", scopeId: projectId, brief: "distinto-b", archetype: "OWNER" }));
    expect((a as { informeId: string }).informeId).not.toBe((b as { informeId: string }).informeId);
  });
  it("concurrent identical submissions collapse to one row via the unique index", async () => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    generateMock.mockResolvedValue("# Resumen Ejecutivo\nCarrera.");
    const form = () => fd({ projectId, scopeType: "project", scopeId: projectId, brief: "carrera", archetype: "OWNER" });
    // Both start before either has persisted, so both clear the pre-check —
    // exactly the real double-submit window (generation takes 15-32s).
    const [r1, r2] = await Promise.all([createInforme(null, form()), createInforme(null, form())]);
    expect(r1).toMatchObject({ ok: true });
    expect(r2).toMatchObject({ ok: true });
    expect((r1 as { informeId: string }).informeId).toBe((r2 as { informeId: string }).informeId);
    expect(await prisma.informe.count({ where: { projectId, brief: "carrera" } })).toBe(1);
  });
  it("surfaces generator failures as a friendly error", async () => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    generateMock.mockRejectedValue(new Error("api down"));
    const res = await createInforme(null, fd({ projectId, scopeType: "project", scopeId: projectId, brief: "y", archetype: "OWNER" }));
    expect(res).toMatchObject({ ok: false });
  });
  it("success notifies the requester (informe.ready), failure notifies with the reason (informe.failed)", async () => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    generateMock.mockResolvedValue("# Resumen Ejecutivo\nNotificado.");
    const ok = await createInforme(null, fd({ projectId, scopeType: "project", scopeId: projectId, brief: "notifica-ok", archetype: "OWNER" }));
    expect(ok).toMatchObject({ ok: true, status: "READY" });
    const ready = await prisma.notification.findFirst({ where: { companyId, userId: managerId, eventKey: "informe.ready" } });
    expect(ready).toMatchObject({ severity: "SUCCESS", projectId });
    expect(ready?.link).toBe(`/app/projects/${projectId}/informes`);

    generateMock.mockRejectedValue(new Error("api down"));
    const bad = await createInforme(null, fd({ projectId, scopeType: "project", scopeId: projectId, brief: "notifica-fail", archetype: "OWNER" }));
    expect(bad).toMatchObject({ ok: false });
    const failed = await prisma.notification.findFirst({ where: { companyId, userId: managerId, eventKey: "informe.failed" } });
    expect(failed).toMatchObject({ severity: "IMPORTANT", projectId });
  });
  it("a fresh PENDING row dedupes: no second generation is started while one is running", async () => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    generateMock.mockClear();
    const seeded = await prisma.informe.findFirstOrThrow({ where: { projectId, brief: "idempotente" }, select: { idempotencyKey: true, id: true } });
    await prisma.informe.update({ where: { id: seeded.id }, data: { status: "PENDING", startedAt: new Date(), contentMd: "" } });
    const res = await createInforme(null, fd({ projectId, scopeType: "project", scopeId: projectId, brief: "idempotente", archetype: "OWNER" }));
    expect(res).toMatchObject({ ok: true, status: "PENDING", informeId: seeded.id });
    expect(generateMock).not.toHaveBeenCalled();
  });
  it("an identical submission times out the orphan and creates a new attempt", async () => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    generateMock.mockClear();
    generateMock.mockResolvedValue("# Resumen Ejecutivo\nRecuperado.");
    const seeded = await prisma.informe.findFirstOrThrow({ where: { projectId, brief: "idempotente" }, select: { id: true } });
    await prisma.informe.update({
      where: { id: seeded.id },
      data: { status: "PENDING", contentMd: "", startedAt: new Date(Date.now() - 10 * 60_000) },
    });
    const res = await createInforme(null, fd({ projectId, scopeType: "project", scopeId: projectId, brief: "idempotente", archetype: "OWNER" }));
    expect(res).toMatchObject({ ok: true, status: "READY" });
    expect(res).not.toMatchObject({ informeId: seeded.id });
    expect(generateMock).toHaveBeenCalledTimes(1);
    const row = await prisma.informe.findUniqueOrThrow({ where: { id: seeded.id } });
    expect(row).toMatchObject({ status: "FAILED", errorMessage: "informeTimedOut" });
    expect(row.contentMd).toBe("");
  });
  it("a FAILED row is retried on resubmission", async () => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    generateMock.mockRejectedValueOnce(new Error("api down"));
    const first = await createInforme(null, fd({ projectId, scopeType: "project", scopeId: projectId, brief: "reintento", archetype: "OWNER" }));
    expect(first).toMatchObject({ ok: false });
    generateMock.mockResolvedValue("# Resumen Ejecutivo\nSegundo intento.");
    const second = await createInforme(null, fd({ projectId, scopeType: "project", scopeId: projectId, brief: "reintento", archetype: "OWNER" }));
    expect(second).toMatchObject({ ok: true, status: "READY" });
    expect(await prisma.informe.count({ where: { projectId, brief: "reintento" } })).toBe(2);
    expect(await prisma.informe.count({ where: { projectId, brief: "reintento", status: "FAILED" } })).toBe(1);
  });
  it("retry keeps the failed row, copies its scope and dates, and deduplicates concurrent clicks", async () => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    const notifyWhere = { projectId, userId: managerId, eventKey: "informe.ready" };
    const readyBefore = await prisma.notification.count({ where: notifyWhere });
    generateMock.mockRejectedValueOnce(new Error("first attempt failed"));
    await createInforme(null, fd({
      scopeType: "project", scopeId: projectId, brief: "retry row",
      archetype: "PERSONAL_FEEDBACK", from: "2026-01-04", to: "2026-01-05",
    }));
    const failed = await prisma.informe.findFirstOrThrow({ where: { projectId, brief: "retry row" } });
    expect(failed).toMatchObject({ status: "FAILED", finishedAt: expect.any(Date) });

    authMock.mockResolvedValueOnce({ user: { id: noFirmaId, companyId, role: "ADMIN" } });
    expect(await retryInforme(null, fd({ informeId: failed.id }))).toMatchObject({ ok: false });
    // A retry snapshots the signer as they are at retry time.
    await prisma.user.update({ where: { id: managerId }, data: { name: "Mgr Inf Renamed", signatureKey: "firma-inf-2.png" } });
    generateMock.mockClear();
    generateMock.mockResolvedValue("# Informe reintentado");
    const results = await Promise.all([
      retryInforme(null, fd({ informeId: failed.id })),
      retryInforme(null, fd({ informeId: failed.id })),
    ]);
    const next = await prisma.informe.findUniqueOrThrow({ where: { retryOfId: failed.id } });
    expect(results.every((result) => result.ok && result.informeId === next.id)).toBe(true);
    expect(next).toMatchObject({
      status: "READY", projectId, archetype: failed.archetype,
      periodFrom: failed.periodFrom, periodTo: failed.periodTo,
      startedAt: expect.any(Date), finishedAt: expect.any(Date),
      requesterName: "Mgr Inf Renamed", requesterSignatureKey: "firma-inf-2.png",
    });
    expect(await prisma.informe.findUnique({ where: { id: failed.id } })).toMatchObject({
      status: "FAILED", idempotencyKey: null, requesterName: "Mgr Inf", requesterSignatureKey: "firma-inf.png",
    });
    expect(generateMock).toHaveBeenCalledTimes(1);
    expect(await prisma.notification.count({ where: notifyWhere })).toBe(readyBefore + 1);
    await prisma.user.update({ where: { id: managerId }, data: { name: "Mgr Inf", signatureKey: "firma-inf.png" } });
  });

  it("times out orphaned work on read and prevents late results from notifying twice", async () => {
    const past = new Date(Date.now() - 6 * 60_000);
    const data = { projectId, requestedById: managerId, contentMd: "", model: "fixture", createdAt: past };
    const old = await prisma.informe.create({ data: { ...data, brief: "orphan with no start", status: "PENDING" } });
    const queued = await prisma.informe.create({ data: { ...data, brief: "orphan before claim", status: "QUEUED" } });
    const fresh = await prisma.informe.create({ data: { ...data, brief: "fresh start", startedAt: new Date(), status: "PENDING" } });
    const where = { projectId, userId: managerId, eventKey: "informe.failed" };
    const failuresBefore = await prisma.notification.count({ where });
    await Promise.all([
      expireInformes(projectId, companyId),
      expireInformes(projectId, companyId),
    ]);
    for (const job of [old, queued]) {
      expect(await prisma.informe.findUnique({ where: { id: job.id } })).toMatchObject({
        status: "FAILED", errorMessage: "informeTimedOut", finishedAt: expect.any(Date),
      });
    }
    expect(await prisma.informe.findUnique({ where: { id: fresh.id } })).toMatchObject({ status: "PENDING" });
    expect(await finishInforme(old, companyId, { contentMd: "# Late" })).toBe(false);
    expect(await prisma.notification.count({ where })).toBe(failuresBefore + 2);
  });

  it("tells the user the generator is unavailable on exhausted credit, and logs the cause", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    // Shape observed live from the real API: 400 invalid_request_error, which
    // is neither a 401 nor a 429, so it used to fall through to "Intentalo de
    // nuevo" — advice that can never succeed until the account is topped up.
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    generateMock.mockRejectedValue(
      new Anthropic.APIError(
        400,
        { type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits." } },
        '  400 {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits."}}',
        undefined,
      ),
    );
    const res = await createInforme(null, fd({ projectId, scopeType: "project", scopeId: projectId, brief: "saldo", archetype: "OWNER" }));
    expect(res).toMatchObject({ ok: false });
    expect((res as { error?: string }).error).toBe("El generador de informes no está disponible por ahora. Contacta a soporte.");
    // The billing detail stays on the server.
    expect(log).toHaveBeenCalledWith("[informes] generation failed: informeNoCredit", expect.any(Anthropic.APIError));
    log.mockRestore();
    // Background lifecycle: the attempt leaves a FAILED row carrying the real
    // reason — visible and retryable, never a downloadable/usable informe.
    const failed = await prisma.informe.findFirst({ where: { projectId, brief: "saldo" } });
    expect(failed).toMatchObject({ status: "FAILED" });
    expect(failed?.errorMessage).toBe("informeNoCredit");
    expect(await prisma.informe.count({ where: { projectId, brief: "saldo", status: "READY" } })).toBe(0);
  });
  it("returns a missing-key error immediately when ANTHROPIC_API_KEY is absent", async () => {
    const saved = process.env.ANTHROPIC_API_KEY;
    try {
      delete process.env.ANTHROPIC_API_KEY;
      authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
      const res = await createInforme(null, fd({ projectId, scopeType: "project", scopeId: projectId, brief: "z", archetype: "OWNER" }));
      expect(res).toMatchObject({ ok: false });
      expect((res as { error?: string }).error).toBe("El generador de informes no está disponible por ahora. Contacta a soporte.");
    } finally {
      process.env.ANTHROPIC_API_KEY = saved;
    }
  });
});
