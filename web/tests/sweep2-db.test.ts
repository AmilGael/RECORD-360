import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { generateRegistrationCode } from "@/lib/project/registration-code";
import { appendRegistro } from "@/lib/registro/append";
import { verifyChain } from "@/lib/registro/hash";
import { toStored } from "@/lib/registro/map";
import { resolveRecipients } from "@/lib/notifications/events";
import { loadPendingItems, countPendingItems } from "@/lib/notifications/pending";
import { listUnsignedConcluded, openReminderWhere, openRequestWhere } from "@/lib/work/action-rules";
import { loadChangeRequestRows } from "@/lib/project/request-rows";
import { getNotificationSections } from "@/lib/notifications/sections";
import { notificationWhereSql } from "@/lib/notifications/query";
import { messageFields } from "@/lib/notifications/messages";
import { CHANGE_SEAL_VERSION_V2, verifyChangeSeal } from "@/lib/cambios/seal";
import { rateLimitReset } from "@/lib/auth/rate-limit";

const authMock = vi.hoisted(() => vi.fn());
const generateMock = vi.hoisted(() => vi.fn());
const loadSealMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/report/seal", () => ({ loadCompanySealPng: loadSealMock }));
vi.mock("@/lib/informes/client", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/informes/client")>()),
  INFORME_MODEL: "claude-sonnet-5-5",
  generateInformeContent: generateMock,
}));

import { createInforme } from "@/app/actions/informes";
import { resolveChangeRequest } from "@/app/actions/cambios";
import { purgePartida } from "@/app/actions/partida-crud";
import { GET as projectReportGet } from "@/app/api/projects/[id]/report/route";
import { GET as segmentReportGet } from "@/app/api/segments/[id]/report/route";
import { GET as partidaReportGet } from "@/app/api/partidas/[id]/report/route";

const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

let companyId = "", otherCompanyId = "";
let adminId = "", residentId = "", outsiderId = "";
let activeProjectId = "", archivedProjectId = "", otherProjectId = "";
let segmentId = "", activePartidaId = "", archivedPartidaId = "";

beforeAll(async () => {
  const s = `sw2-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  companyId = (await prisma.company.create({ data: { name: `SW2 Co ${s}`, sealKey: "seal-sw2.png" } })).id;
  otherCompanyId = (await prisma.company.create({ data: { name: `SW2 Other ${s}` } })).id;
  adminId = (await prisma.user.create({
    data: { email: `adm-${s}@x.do`, name: "Adm SW2", role: "ADMIN", companyId, passwordHash: "x", signatureKey: "sig-sw2.png" },
  })).id;
  residentId = (await prisma.user.create({
    data: { email: `res-${s}@x.do`, name: "Res SW2", role: "RESIDENT", companyId, passwordHash: "x" },
  })).id;
  outsiderId = (await prisma.user.create({
    data: { email: `out-${s}@x.do`, name: "Out SW2", role: "RESIDENT", companyId: otherCompanyId, passwordHash: "x" },
  })).id;

  activeProjectId = (await prisma.project.create({
    data: { companyId, name: `Active ${s}`, registrationCode: generateRegistrationCode() },
  })).id;
  archivedProjectId = (await prisma.project.create({
    data: { companyId, name: `Archived ${s}`, archivedAt: new Date(), registrationCode: generateRegistrationCode() },
  })).id;
  otherProjectId = (await prisma.project.create({
    data: { companyId: otherCompanyId, name: `Other ${s}`, registrationCode: generateRegistrationCode() },
  })).id;

  await prisma.projectAssignment.createMany({
    data: [
      { projectId: activeProjectId, userId: residentId, role: "RESIDENT" },
      { projectId: archivedProjectId, userId: residentId, role: "RESIDENT" },
      { projectId: otherProjectId, userId: outsiderId, role: "RESIDENT" },
    ],
  });

  segmentId = (await prisma.segment.create({ data: { projectId: activeProjectId, name: "Bloque SW2" } })).id;
  activePartidaId = (await prisma.partida.create({ data: { projectId: activeProjectId, segmentId, name: "Partida Activa" } })).id;
  archivedPartidaId = (await prisma.partida.create({ data: { projectId: archivedProjectId, name: "Partida Archivada" } })).id;
});

afterAll(async () => {
  await Promise.all([
    rateLimitReset(`informe:user:${adminId}`),
    rateLimitReset(`informe:company:${companyId}`),
  ]);
  const projects = { in: [activeProjectId, archivedProjectId, otherProjectId] };
  await prisma.notification.deleteMany({ where: { companyId: { in: [companyId, otherCompanyId] } } });
  await prisma.auditLog.deleteMany({ where: { companyId: { in: [companyId, otherCompanyId] } } });
  await prisma.informe.deleteMany({ where: { projectId: projects } });
  await prisma.changeRequestPartida.deleteMany({ where: { changeRequest: { projectId: projects } } });
  await prisma.changeRequestSegment.deleteMany({ where: { changeRequest: { projectId: projects } } });
  await prisma.changeRequest.deleteMany({ where: { projectId: projects } });
  await prisma.registro.deleteMany({ where: { partida: { projectId: projects } } });
  await prisma.partida.deleteMany({ where: { projectId: projects } });
  await prisma.segment.deleteMany({ where: { projectId: projects } });
  await prisma.projectAssignment.deleteMany({ where: { projectId: projects } });
  await prisma.project.deleteMany({ where: { id: projects } });
  await prisma.user.deleteMany({ where: { companyId: { in: [companyId, otherCompanyId] } } });
  await prisma.company.deleteMany({ where: { id: { in: [companyId, otherCompanyId] } } });
});

describe("C1: appendRegistroTx monotonic serverCreatedAt", () => {
  it("advances serverCreatedAt past tip even when Date.now() steps backward", async () => {
    const p = await prisma.partida.create({ data: { projectId: activeProjectId, name: "Monotonic Ledger" } });
    const first = await appendRegistro({
      partidaId: p.id, authorId: adminId, category: null, text: "first",
      progressPct: null, gpsLat: null, gpsLng: null, locationId: null, attachments: [],
    });

    const spy = vi.spyOn(Date, "now").mockReturnValue(first.serverCreatedAt.getTime() - 60_000);
    try {
      const second = await appendRegistro({
        partidaId: p.id, authorId: adminId, category: null, text: "second",
        progressPct: null, gpsLat: null, gpsLng: null, locationId: null, attachments: [],
      });
      expect(second.serverCreatedAt.getTime()).toBe(first.serverCreatedAt.getTime() + 1);
      expect(second.prevHash).toBe(first.hash);

      const ordered = await prisma.registro.findMany({
        where: { partidaId: p.id },
        orderBy: [{ serverCreatedAt: "asc" }, { id: "asc" }],
        include: { attachments: true },
      });
      expect(ordered.map((r) => r.id)).toEqual([first.id, second.id]);
      expect(verifyChain(ordered.map(toStored)).ok).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("C3 & C4: archived projects excluded from recipients and pending queries", () => {
  it("C3: resolveRecipients excludes assigned residents on archived projects", async () => {
    const activeIds = await resolveRecipients({
      key: "partida.created", companyId, actorId: adminId, projectId: activeProjectId, title: "t",
    });
    expect(activeIds).toContain(residentId);

    const archivedIds = await resolveRecipients({
      key: "partida.created", companyId, actorId: adminId, projectId: archivedProjectId, title: "t",
    });
    expect(archivedIds).not.toContain(residentId);
  });

  it("C4: openRequestWhere, openReminderWhere, loadPendingItems and countPendingItems exclude archived projects for ADMIN", async () => {
    const cr = await prisma.changeRequest.create({
      data: {
        projectId: archivedProjectId, code: `SC-ARCH-${Date.now()}`, title: "Archived CR",
        authorId: adminId, kind: "CHANGE", severity: "CRITICAL", status: "OPEN",
      },
    });
    const rem = await appendRegistro({
      partidaId: archivedPartidaId, authorId: adminId, category: null, text: "Archived reminder",
      progressPct: null, gpsLat: null, gpsLng: null, locationId: null, attachments: [],
      reminderDueAt: new Date(Date.now() - 60_000),
    });

    const admin = { id: adminId, companyId, role: "ADMIN" as const };
    try {
      expect(await prisma.changeRequest.count({ where: { ...openRequestWhere(admin), id: cr.id } })).toBe(0);
      expect(await prisma.registro.count({ where: { ...openReminderWhere(admin), id: rem.id } })).toBe(0);
      const pending = await loadPendingItems(admin);
      expect(pending.find((i) => i.id === `req:${cr.id}`)).toBeUndefined();
      expect(pending.find((i) => i.id === `rem:${rem.id}`)).toBeUndefined();
      expect(await countPendingItems(admin)).toBe(0);
    } finally {
      await prisma.changeRequest.delete({ where: { id: cr.id } });
      await prisma.registro.delete({ where: { id: rem.id } });
    }
  });
});

describe("C6: integrating a ChangeRequest writes sealVersion = 2 and verifies", () => {
  it("seals new integrations with v2 covering kind, severity, resolutionNote, and segmentIds", async () => {
    const cr = await prisma.changeRequest.create({
      data: {
        projectId: activeProjectId,
        code: `SC-V2-${Date.now()}`,
        kind: "ALERT",
        severity: "CRITICAL",
        title: "Seal v2 test",
        description: "desc",
        authorId: residentId,
        segments: { create: [{ segmentId }] },
      },
    });
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const fd = new FormData();
    fd.set("changeRequestId", cr.id);
    fd.set("action", "INTEGRATE");
    fd.set("resolutionNote", "Integrada con sello v2");
    await resolveChangeRequest(fd);

    const updated = await prisma.changeRequest.findUniqueOrThrow({
      where: { id: cr.id },
      include: { segments: true, partidas: true },
    });
    expect(updated.sealVersion).toBe(CHANGE_SEAL_VERSION_V2);
    expect(updated.seal).toMatch(/^[0-9a-f]{64}$/);
    expect(
      verifyChangeSeal({
        seal: updated.seal,
        sealVersion: updated.sealVersion,
        code: updated.code,
        kind: updated.kind,
        severity: updated.severity,
        title: updated.title,
        description: updated.description,
        resolutionNote: updated.resolutionNote,
        costImpact: updated.costImpact == null ? null : String(updated.costImpact),
        daysImpact: updated.daysImpact,
        segmentIds: updated.segments.map((s) => s.segmentId),
        partidaIds: updated.partidas.map((p) => p.partidaId),
        authorId: updated.authorId,
        resolvedById: updated.resolvedById,
        resolvedAt: updated.resolvedAt,
      }),
    ).toBe(true);
  });
});

describe("C7 & C9: English notification search and partida.deleted filter", () => {
  it("C7: searching in English matches Spanish-stored rows via messageKey template text", async () => {
    const n = await prisma.notification.create({
      data: {
        companyId,
        userId: residentId,
        type: "partida.completed",
        eventKey: "partida.completed",
        projectId: activeProjectId,
        ...messageFields("partida.completed", { name: "Zapatas Norte" }),
      },
    });
    try {
      const enRes = await getNotificationSections(
        residentId,
        { lane: "activity", q: "Work item completed" },
        { unreadPage: 1, readPage: 1, pageSize: 10 },
        "en",
      );
      expect(enRes.unread.items.some((i) => i.id === n.id)).toBe(true);
    } finally {
      await prisma.notification.delete({ where: { id: n.id } });
    }
  });

  it("C9: purgePartida emits eventKey='partida.deleted' and filter matches both new and legacy rows", async () => {
    const doomed = await prisma.partida.create({ data: { projectId: activeProjectId, name: "Para Purgar" } });
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const fd = new FormData();
    fd.set("partidaId", doomed.id);
    await purgePartida(fd);

    const emitted = await prisma.notification.findFirstOrThrow({
      where: { userId: residentId, eventKey: "partida.deleted", messageKey: "delete.partida" },
    });
    expect(emitted.projectId).toBe(activeProjectId);

    // Also verify legacy row (eventKey=null, type='delete.permanent', messageKey='delete.partida') matches
    const legacy = await prisma.notification.create({
      data: {
        companyId,
        userId: residentId,
        type: "delete.permanent",
        eventKey: null,
        ...messageFields("delete.partida", { name: "Legacy Partida", actor: "Adm" }),
      },
    });
    const segPurge = await prisma.notification.create({
      data: {
        companyId,
        userId: residentId,
        type: "delete.permanent",
        eventKey: null,
        ...messageFields("delete.segment", { name: "Legacy Bloque", actor: "Adm" }),
      },
    });
    try {
      const matched = await prisma.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "Notification"
        WHERE ${notificationWhereSql(residentId, { type: "partida.deleted" })}
      `;
      const ids = matched.map((r) => r.id);
      expect(ids).toContain(emitted.id);
      expect(ids).toContain(legacy.id);
      expect(ids).not.toContain(segPurge.id);
    } finally {
      await prisma.notification.deleteMany({ where: { id: { in: [emitted.id, legacy.id, segPurge.id] } } });
    }
  });
});

describe("C10: inlined unsignedConcludedSql and bounded list queries", () => {
  it("listUnsignedConcluded does not issue a separate prisma.project.findMany query", async () => {
    const spy = vi.spyOn(prisma.project, "findMany");
    try {
      await listUnsignedConcluded({ id: adminId, companyId, role: "ADMIN" });
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("loadChangeRequestRows applies the 200-row cap", async () => {
    const spy = vi.spyOn(prisma.changeRequest, "findMany");
    try {
      await loadChangeRequestRows({ projectId: activeProjectId }, companyId);
      expect(spy).toHaveBeenCalledWith(expect.objectContaining({ take: 200 }));
    } finally {
      spy.mockRestore();
    }
  });
});

describe("B4: DB-backed rate limit on createInforme", () => {
  it("rejects the 11th informe for a user in the same hour with an error", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    loadSealMock.mockResolvedValue(PNG_1PX);
    generateMock.mockResolvedValue("# Resumen Ejecutivo\nOk.");
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    await rateLimitReset(`informe:user:${adminId}`);
    await rateLimitReset(`informe:company:${companyId}`);

    try {
      for (let i = 0; i < 10; i++) {
        const f = new FormData();
        f.set("scopeType", "project");
        f.set("scopeId", activeProjectId);
        f.set("archetype", "OWNER");
        f.set("brief", `Rate limit test ${i}`);
        const res = await createInforme(null, f);
        expect(res.ok).toBe(true);
      }
      const over = new FormData();
      over.set("scopeType", "project");
      over.set("scopeId", activeProjectId);
      over.set("archetype", "OWNER");
      over.set("brief", "Rate limit test 11");
      const blocked = await createInforme(null, over);
      expect(blocked.ok).toBe(false);
      if (!blocked.ok) expect(blocked.error).toMatch(/límite|limit/i);
    } finally {
      delete process.env.ANTHROPIC_API_KEY;
      await rateLimitReset(`informe:user:${adminId}`);
      await rateLimitReset(`informe:company:${companyId}`);
    }
  });
});

describe("B7: Cache-Control: private, no-store on PDF routes", () => {
  it("sets Cache-Control: private, no-store on project, segment, and partida PDF routes", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    loadSealMock.mockResolvedValue(PNG_1PX);

    const projRes = await projectReportGet(new Request(`http://test/api/projects/${activeProjectId}/report`), {
      params: Promise.resolve({ id: activeProjectId }),
    });
    expect(projRes.status).toBe(200);
    expect(projRes.headers.get("cache-control")).toBe("private, no-store");

    const segRes = await segmentReportGet(new Request(`http://test/api/segments/${segmentId}/report`), {
      params: Promise.resolve({ id: segmentId }),
    });
    expect(segRes.status).toBe(200);
    expect(segRes.headers.get("cache-control")).toBe("private, no-store");

    const partRes = await partidaReportGet(new Request(`http://test/api/partidas/${activePartidaId}/report`), {
      params: Promise.resolve({ id: activePartidaId }),
    });
    expect(partRes.status).toBe(200);
    expect(partRes.headers.get("cache-control")).toBe("private, no-store");
  });
});
