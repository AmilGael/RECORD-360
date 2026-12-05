import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { generateRegistrationCode } from "@/lib/project/registration-code";
import { dictionaries } from "@/i18n/dictionaries";
import { zonedDate } from "@/lib/time/zone";
import type { SessionUser } from "@/lib/authz/projects";

const authMock = vi.hoisted(() => vi.fn());
const revalidatePathMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));

import { createPartida } from "@/app/actions/admin";
import { setPartidaDueDate } from "@/app/actions/project-edit";
import { formatDueDate, isPastDue } from "@/lib/partida/due-date";
import { partidaCardModel } from "@/lib/partida/card-model";
import { getPartidaPreview } from "@/lib/partida/preview";
import { loadPendingItems, countPendingItems } from "@/lib/notifications/pending";
import { rejectedText } from "./helpers/user-message";

let companyId = "", otherCompanyId = "";
let managerId = "", residentId = "", assignedId = "", otherAdminId = "";
let projectId = "", archivedProjectId = "", otherProjectId = "";
let segmentId = "";

const dayFromToday = (days: number) => {
  const today = new Date(`${zonedDate(new Date())}T00:00:00Z`);
  return new Date(today.getTime() + days * 86_400_000);
};
const iso = (d: Date) => d.toISOString().slice(0, 10);

function fd(entries: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.set(k, v);
  return f;
}
const as = (id: string, role: string, company = companyId) => authMock.mockResolvedValue({ user: { id, companyId: company, role } });
const manager = (): SessionUser => ({ id: managerId, companyId, role: "MANAGER" });

beforeAll(async () => {
  const s = `due-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  companyId = (await prisma.company.create({ data: { name: `Due Co ${s}` } })).id;
  otherCompanyId = (await prisma.company.create({ data: { name: `Due Other ${s}` } })).id;
  const user = (name: string, role: "ADMIN" | "MANAGER" | "RESIDENT", co = companyId) =>
    prisma.user.create({ data: { email: `${name}-${s}@x.do`, name, role, companyId: co, passwordHash: "x" } });
  managerId = (await user("m", "MANAGER")).id;
  residentId = (await user("r", "RESIDENT")).id;
  assignedId = (await user("a", "RESIDENT")).id;
  otherAdminId = (await user("o", "ADMIN", otherCompanyId)).id;
  const project = (name: string, co = companyId, archivedAt: Date | null = null) =>
    prisma.project.create({ data: { companyId: co, name: `${name} ${s}`, archivedAt, registrationCode: generateRegistrationCode() } });
  projectId = (await project("Due Obra")).id;
  archivedProjectId = (await project("Due Archivada", companyId, new Date())).id;
  otherProjectId = (await project("Due Ajena", otherCompanyId)).id;
  segmentId = (await prisma.segment.create({ data: { projectId, name: "Bloque D" } })).id;
  await prisma.projectAssignment.create({ data: { projectId, userId: assignedId, role: "RESIDENT" } });
});

afterAll(async () => {
  const projects = { in: [projectId, archivedProjectId, otherProjectId] };
  await prisma.notification.deleteMany({ where: { companyId: { in: [companyId, otherCompanyId] } } });
  await prisma.auditLog.deleteMany({ where: { companyId: { in: [companyId, otherCompanyId] } } });
  await prisma.partida.deleteMany({ where: { projectId: projects } });
  await prisma.segment.deleteMany({ where: { projectId: projects } });
  await prisma.projectAssignment.deleteMany({ where: { projectId: projects } });
  await prisma.project.deleteMany({ where: { id: projects } });
  await prisma.user.deleteMany({ where: { companyId: { in: [companyId, otherCompanyId] } } });
  await prisma.company.deleteMany({ where: { id: { in: [companyId, otherCompanyId] } } });
  await prisma.$disconnect();
});

beforeEach(() => { authMock.mockReset(); revalidatePathMock.mockReset(); });

const named = (name: string) => prisma.partida.findFirstOrThrow({ where: { name, projectId } });
const dueAudits = (targetId: string) =>
  prisma.auditLog.findMany({ where: { targetId, action: "partida.due_date" }, orderBy: { createdAt: "asc" } });

describe("due date on create", () => {
  it("is optional", async () => {
    as(managerId, "MANAGER");
    await createPartida(fd({ projectId, name: "Sin fecha", dueDate: "" }));
    expect((await named("Sin fecha")).dueDate).toBeNull();
  });

  it.each([["ungrouped", ""], ["in a bloque", "Bloque D"]])("stores the calendar date and audits it (%s)", async (label, segment) => {
    as(managerId, "MANAGER");
    const name = `Con fecha ${label}`;
    await createPartida(fd({ projectId, name, segment, dueDate: "2027-03-09" }));
    const p = await named(name);
    expect(p.dueDate!.toISOString()).toBe("2027-03-09T00:00:00.000Z");
    expect(p.segmentId).toBe(segment ? segmentId : null);
    const [audit] = await dueAudits(p.id);
    expect(audit.metadata).toMatchObject({ from: null, to: "2027-03-09" });
  });

  it.each(["2027-02-30", "09/03/2027", "mañana"])("rejects %s and creates nothing", async (dueDate) => {
    as(managerId, "MANAGER");
    expect(await rejectedText(createPartida(fd({ projectId, name: `Mala ${dueDate}`, dueDate })))).toBe(dictionaries.es.serverErrors.invalidDueDate);
    expect(await prisma.partida.count({ where: { projectId, name: `Mala ${dueDate}` } })).toBe(0);
  });
});

describe("setPartidaDueDate", () => {
  it("sets, changes and clears the date, auditing each real change once", async () => {
    const p = await prisma.partida.create({ data: { projectId, name: "Editable" } });
    as(assignedId, "RESIDENT"); // whoever can edit a partida today: assigned or company-wide

    await setPartidaDueDate(fd({ partidaId: p.id, dueDate: "2027-01-15" }));
    await setPartidaDueDate(fd({ partidaId: p.id, dueDate: "2027-01-15" })); // no change, no audit
    await setPartidaDueDate(fd({ partidaId: p.id, dueDate: "2027-02-01" }));
    await setPartidaDueDate(fd({ partidaId: p.id, dueDate: "" }));

    expect((await prisma.partida.findUniqueOrThrow({ where: { id: p.id } })).dueDate).toBeNull();
    expect((await dueAudits(p.id)).map((a) => a.metadata)).toMatchObject([
      { from: null, to: "2027-01-15" },
      { from: "2027-01-15", to: "2027-02-01" },
      { from: "2027-02-01", to: null },
    ]);
    expect(revalidatePathMock).toHaveBeenCalledWith("/app", "layout");
  });

  it("refuses someone who cannot edit the partida, and another company", async () => {
    const p = await prisma.partida.create({ data: { projectId, name: "Ajena" } });
    as(residentId, "RESIDENT");
    await expect(setPartidaDueDate(fd({ partidaId: p.id, dueDate: "2027-01-15" }))).rejects.toThrow("Forbidden");
    as(otherAdminId, "ADMIN", otherCompanyId);
    await expect(setPartidaDueDate(fd({ partidaId: p.id, dueDate: "2027-01-15" }))).rejects.toThrow("Forbidden");
    expect((await prisma.partida.findUniqueOrThrow({ where: { id: p.id } })).dueDate).toBeNull();
  });

  it("rejects an impossible date", async () => {
    const p = await prisma.partida.create({ data: { projectId, name: "Imposible" } });
    as(managerId, "MANAGER");
    expect(await rejectedText(setPartidaDueDate(fd({ partidaId: p.id, dueDate: "2027-13-01" })))).toBe(dictionaries.es.serverErrors.invalidDueDate);
  });
});

describe("what past due means", () => {
  // 03:00 UTC on the 5th is still the evening of the 4th in Santo Domingo.
  const now = new Date("2026-12-05T03:00:00Z");

  it("compares calendar days in Santo Domingo", () => {
    expect(isPastDue("2026-12-03", now)).toBe(true);
    expect(isPastDue("2026-12-04", now)).toBe(false);
    expect(isPastDue("2026-12-05", now)).toBe(false);
  });

  it("writes the day first in Spanish and never shifts the day", () => {
    expect(formatDueDate("2027-03-09", "es")).toMatch(/^9 mar 2027$/);
    expect(formatDueDate("2027-03-09", "en")).toBe("Mar 9, 2027");
  });

  it("shows on the card, and marks it only while the partida is open", () => {
    const row = { id: "p", name: "N", progressPct: 10, dueDate: "2026-12-03" };
    const ctx = { lang: "es" as const, now, blockName: null, recordCount: 1, lastActivityAt: now };
    expect(partidaCardModel(row, ctx).due).toEqual({ date: formatDueDate("2026-12-03", "es"), overdue: true });
    expect(partidaCardModel({ ...row, completedAt: now.toISOString() }, ctx).due?.overdue).toBe(false);
    expect(partidaCardModel({ ...row, dueDate: null }, ctx).due).toBeNull();
  });

  it("is part of the preview", async () => {
    const p = await prisma.partida.create({ data: { projectId, name: "Preview", dueDate: new Date("2027-04-02T00:00:00Z") } });
    expect((await getPartidaPreview(manager(), p.id))!.dueDate).toBe("2027-04-02");
  });
});

describe("Pendientes lists a partida past its due date", () => {
  let overdueId = "";
  beforeAll(async () => {
    const make = (name: string, data: Partial<{ projectId: string; dueDate: Date; completedAt: Date; deletedAt: Date }>) =>
      prisma.partida.create({ data: { projectId, name, ...data } });
    overdueId = (await make("Vence ayer", { dueDate: dayFromToday(-1) })).id;
    await make("Vence hoy", { dueDate: dayFromToday(0) });
    await make("Vence mañana", { dueDate: dayFromToday(1) });
    await make("Concluida vencida", { dueDate: dayFromToday(-1), completedAt: new Date() });
    await make("Archivada vencida", { dueDate: dayFromToday(-1), deletedAt: new Date() });
    await make("Obra archivada vencida", { projectId: archivedProjectId, dueDate: dayFromToday(-1) });
  });

  const dueItems = async (user = manager()) => (await loadPendingItems(user)).filter((i) => i.kind === "partida");

  it("only open, unarchived and before today, with its status and date", async () => {
    const items = await dueItems();
    expect(items.map((i) => i.title)).toEqual(["Vence ayer"]);
    expect(items[0]).toMatchObject({
      id: `due:${overdueId}`,
      overdue: true,
      dueDate: iso(dayFromToday(-1)),
      severity: "IMPORTANT",
      deepLink: `/app/partidas/${overdueId}`,
      partidaName: null,
    });
  });

  it("counts it, scoped to the obras the user can open", async () => {
    const all = await loadPendingItems(manager());
    expect(await countPendingItems(manager())).toBe(all.length);
    const unassigned: SessionUser = { id: residentId, companyId, role: "RESIDENT" };
    expect(await countPendingItems(unassigned)).toBe(0);
    expect(await dueItems(unassigned)).toEqual([]);
  });

  it("follows the kind, project, severity and overdue filters", async () => {
    expect((await loadPendingItems(manager(), { kind: "partida" })).map((i) => i.kind)).toEqual(["partida"]);
    expect((await loadPendingItems(manager(), { kind: "reminder" })).filter((i) => i.kind === "partida")).toEqual([]);
    expect(await loadPendingItems(manager(), { kind: "partida", projectId: archivedProjectId })).toEqual([]);
    expect(await loadPendingItems(manager(), { kind: "partida", severity: "CRITICAL" })).toEqual([]);
    expect(await loadPendingItems(manager(), { kind: "partida", onlyOverdue: true })).toHaveLength(1);
  });
});
