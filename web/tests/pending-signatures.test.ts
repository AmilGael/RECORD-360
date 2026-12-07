import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { generateRegistrationCode } from "@/lib/project/registration-code";
import type { SessionUser } from "@/lib/authz/projects";

const authMock = vi.hoisted(() => vi.fn());
const revalidatePathMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));

import { concludePartida, reopenPartida } from "@/app/actions/lifecycle";
import { lockPartidaLedger } from "@/lib/registro/ledger-lock";
import { signPartida } from "@/app/actions/signatures";
import { loadPendingItems, countPendingItems } from "@/lib/notifications/pending";

// R-06 (owner decision 2A): a concluded, unarchived partida stays pending until
// somebody signs it at or after its conclusion.

const PASSWORD = "firma-pendiente-1234";
let companyId = "", otherCompanyId = "";
let adminId = "", residentId = "", unassignedId = "", otherAdminId = "";
let projectId = "", archivedProjectId = "";

const admin = (): SessionUser => ({ id: adminId, companyId, role: "ADMIN" });
const resident = (): SessionUser => ({ id: residentId, companyId, role: "RESIDENT" });
const HOUR = 3_600_000;

function fd(entries: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.set(k, v);
  return f;
}
const as = (user: SessionUser) => authMock.mockResolvedValue({ user });

const waiting = async (user: SessionUser = admin()) =>
  (await loadPendingItems(user)).filter((i) => i.kind === "signature");
const waitingNames = async (user: SessionUser = admin()) => (await waiting(user)).map((i) => i.title).sort();

async function partida(name: string, data: { projectId?: string; completedAt?: Date | null; deletedAt?: Date } = {}) {
  return prisma.partida.create({ data: { projectId, name, ...data } });
}
async function signature(partidaId: string, signedAt: Date) {
  await prisma.signature.create({
    data: { companyId, partidaId, signerId: adminId, signerName: "Admin", signerRole: "ADMIN", chainHead: "", seal: "s", signedAt },
  });
}

beforeAll(async () => {
  const s = `sig-pend-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  companyId = (await prisma.company.create({ data: { name: `SP Co ${s}` } })).id;
  otherCompanyId = (await prisma.company.create({ data: { name: `SP Other ${s}` } })).id;
  const user = (name: string, role: "ADMIN" | "RESIDENT", co = companyId) =>
    prisma.user.create({ data: { email: `${name}-${s}@x.do`, name, role, companyId: co, passwordHash } });
  adminId = (await user("adm", "ADMIN")).id;
  residentId = (await user("res", "RESIDENT")).id;
  unassignedId = (await user("una", "RESIDENT")).id;
  otherAdminId = (await user("oth", "ADMIN", otherCompanyId)).id;
  projectId = (await prisma.project.create({ data: { companyId, name: `SP Obra ${s}`, registrationCode: generateRegistrationCode() } })).id;
  archivedProjectId = (await prisma.project.create({ data: { companyId, name: `SP Archivada ${s}`, archivedAt: new Date(), registrationCode: generateRegistrationCode() } })).id;
  await prisma.projectAssignment.create({ data: { projectId, userId: residentId, role: "RESIDENT" } });
});

afterAll(async () => {
  const projects = { in: [projectId, archivedProjectId] };
  await prisma.signature.deleteMany({ where: { companyId } });
  await prisma.notification.deleteMany({ where: { companyId } });
  await prisma.auditLog.deleteMany({ where: { companyId } });
  await prisma.partida.deleteMany({ where: { projectId: projects } });
  await prisma.projectAssignment.deleteMany({ where: { projectId: projects } });
  await prisma.project.deleteMany({ where: { id: projects } });
  await prisma.user.deleteMany({ where: { companyId: { in: [companyId, otherCompanyId] } } });
  await prisma.company.deleteMany({ where: { id: { in: [companyId, otherCompanyId] } } });
  await prisma.$disconnect();
});

beforeEach(async () => {
  authMock.mockReset();
  revalidatePathMock.mockReset();
  await prisma.signature.deleteMany({ where: { companyId } });
  await prisma.partida.deleteMany({ where: { projectId: { in: [projectId, archivedProjectId] } } });
});

describe("which concluded partidas wait for a signature", () => {
  it("lists them with a link to the signature section, and no due date", async () => {
    const completedAt = new Date(Date.now() - HOUR);
    const p = await partida("Sin firma", { completedAt });
    await partida("Abierta");
    const items = await waiting();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: `sig:${p.id}`, title: "Sin firma", deepLink: `/app/partidas/${p.id}#firma`,
      concludedAt: completedAt, dueAt: null, overdue: false, severity: "IMPORTANT",
    });
  });

  it("counts a signature made at or after the conclusion, never one made before it", async () => {
    const completedAt = new Date(Date.now() - HOUR);
    const before = await partida("Firmada antes", { completedAt });
    await signature(before.id, new Date(completedAt.getTime() - 1));
    const same = await partida("Firmada al concluir", { completedAt });
    await signature(same.id, completedAt);
    const after = await partida("Firmada después", { completedAt });
    await signature(after.id, new Date(completedAt.getTime() - HOUR));
    await signature(after.id, new Date(completedAt.getTime() + 1000));

    expect(await waitingNames()).toEqual(["Firmada antes"]);
  });

  it("leaves out archived partidas and archived obras", async () => {
    await partida("Archivada", { completedAt: new Date(), deletedAt: new Date() });
    await partida("En obra archivada", { completedAt: new Date(), projectId: archivedProjectId });
    expect(await waiting()).toEqual([]);
  });

  it("is seen by anyone who can open the obra, whatever their role", async () => {
    await partida("Para todos", { completedAt: new Date() });
    expect(await waitingNames(resident())).toEqual(["Para todos"]);
    expect(await waiting({ id: unassignedId, companyId, role: "RESIDENT" })).toEqual([]);
    expect(await waiting({ id: otherAdminId, companyId: otherCompanyId, role: "ADMIN" })).toEqual([]);
    expect(await countPendingItems(resident())).toBe(1);
    expect(await countPendingItems({ id: unassignedId, companyId, role: "RESIDENT" })).toBe(0);
  });

  it("follows the filters and sorts after the other open items", async () => {
    await partida("Vieja vencida", { completedAt: null });
    await prisma.partida.updateMany({ where: { projectId, name: "Vieja vencida" }, data: { dueDate: new Date("2020-01-01T00:00:00Z") } });
    await partida("Concluida", { completedAt: new Date() });
    expect((await loadPendingItems(admin())).map((i) => i.kind)).toEqual(["partida", "signature"]);
    expect((await loadPendingItems(admin(), { kind: "signature" })).map((i) => i.kind)).toEqual(["signature"]);
    expect((await loadPendingItems(admin(), { kind: "partida" })).map((i) => i.kind)).toEqual(["partida"]);
    expect(await loadPendingItems(admin(), { kind: "signature", onlyOverdue: true })).toEqual([]);
    expect(await loadPendingItems(admin(), { kind: "signature", severity: "CRITICAL" })).toEqual([]);
    expect(await loadPendingItems(admin(), { kind: "signature", projectId: archivedProjectId })).toEqual([]);
  });

  it("handles a long list and counts all of it", async () => {
    await prisma.partida.createMany({
      data: Array.from({ length: 600 }, (_, i) => ({ projectId, name: `Larga ${i}`, completedAt: new Date(Date.now() - i * 1000) })),
    });
    const items = await waiting();
    expect(items).toHaveLength(600);
    expect(items[0].title).toBe("Larga 0");
    expect(await countPendingItems(admin())).toBe(600);
  });
});

describe("conclude, sign, reopen, conclude again", () => {
  it("asks for a new signature every time the partida is concluded", async () => {
    const p = await partida("Ciclo");
    as(admin());

    const started = Date.now();
    await concludePartida(fd({ partidaId: p.id }));
    // The conclusion is stamped by the same clock as the signature, in UTC,
    // whatever the database session's time zone is.
    const concluded = (await prisma.partida.findUniqueOrThrow({ where: { id: p.id } })).completedAt!;
    expect(concluded.getTime()).toBeGreaterThanOrEqual(started - 5);
    expect(concluded.getTime()).toBeLessThanOrEqual(Date.now() + 5);
    expect(await waitingNames()).toEqual(["Ciclo"]);

    revalidatePathMock.mockReset();
    await signPartida(fd({ partidaId: p.id, password: PASSWORD }));
    expect(await waiting()).toEqual([]);
    expect(revalidatePathMock).toHaveBeenCalledWith("/app", "layout");

    await reopenPartida(fd({ partidaId: p.id }));
    expect(await waiting()).toEqual([]);

    await new Promise((r) => setTimeout(r, 5));
    await concludePartida(fd({ partidaId: p.id }));
    expect(await waitingNames()).toEqual(["Ciclo"]);

    await signPartida(fd({ partidaId: p.id, password: PASSWORD }));
    expect(await waiting()).toEqual([]);
    expect(await prisma.signature.count({ where: { partidaId: p.id } })).toBe(2);
  });
});

describe("how the queue reads signatures", () => {
  afterEach(() => vi.restoreAllMocks());

  /** Every raw query's rows, with an optional change made right after the first one. */
  function watchRaw(afterFirst?: () => Promise<unknown>) {
    const original = prisma.$queryRaw.bind(prisma) as (...args: unknown[]) => Promise<unknown[]>;
    const results: unknown[][] = [];
    vi.spyOn(prisma, "$queryRaw").mockImplementation((async (...args: unknown[]) => {
      const rows = await original(...args);
      if (results.push(rows) === 1) await afterFirst?.();
      return rows;
    }) as never);
    return results;
  }
  const concluded = (names: string[]) =>
    Promise.all(names.map((name, i) => partida(name, { completedAt: new Date(Date.now() - (i + 1) * 1000) })));

  it("counts in the database without fetching a row per partida", async () => {
    await concluded(["A", "B", "C"]);
    const results = watchRaw();
    const findMany = vi.spyOn(prisma.partida, "findMany");
    expect(await countPendingItems(admin())).toBe(3);
    expect(results.map((r) => r.length)).toEqual([1]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("lists them with one query, so a partida reopened meanwhile cannot break the page", async () => {
    await concluded(["Reabierta", "Quieta"]);
    watchRaw(() => prisma.partida.updateMany({ where: { projectId, name: "Reabierta" }, data: { completedAt: null } }));
    const items = await waiting();
    expect(items.map((i) => i.title)).toEqual(["Reabierta", "Quieta"]);
    for (const item of items) expect(item.concludedAt).toBeInstanceOf(Date);
  });

  it("does not read them when the filters would drop every one", async () => {
    await concluded(["Filtrada"]);
    const results = watchRaw();
    expect(await loadPendingItems(admin(), { onlyOverdue: true })).toEqual([]);
    expect(await loadPendingItems(admin(), { severity: "CRITICAL" })).toEqual([]);
    expect(results).toEqual([]);
    expect((await loadPendingItems(admin(), { severity: "IMPORTANT" })).map((i) => i.title)).toEqual(["Filtrada"]);
  });

  it("has an index for the open, concluded and due-date reads", async () => {
    const rows = await prisma.$queryRaw<{ indexname: string }[]>`
      SELECT indexname FROM pg_indexes WHERE tablename = 'Partida'`;
    expect(rows.map((r) => r.indexname)).toEqual(
      expect.arrayContaining(["Partida_projectId_completedAt_idx", "Partida_projectId_dueDate_idx"]),
    );
  });
});

function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => { open = resolve; });
  return { open, opened };
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("concluding while the ledger is locked", () => {
  afterEach(() => vi.restoreAllMocks());

  it("a signature started on the open partida does not count as signing the conclusion", async () => {
    const p = await partida("Carrera");
    as(admin());
    // signPartida checks the password while it holds the ledger lock.
    const holding = gate(), release = gate();
    const compare = bcrypt.compare.bind(bcrypt) as (a: string, b: string) => Promise<boolean>;
    vi.spyOn(bcrypt, "compare").mockImplementationOnce((async (a: string, b: string) => {
      holding.open();
      await release.opened;
      return compare(a, b);
    }) as never);

    const signing = signPartida(fd({ partidaId: p.id, password: PASSWORD }));
    await holding.opened;
    const concluding = concludePartida(fd({ partidaId: p.id }));
    await pause(300);
    release.open();
    await Promise.all([signing, concluding]);

    const { completedAt } = await prisma.partida.findUniqueOrThrow({ where: { id: p.id } });
    const { signedAt } = await prisma.signature.findFirstOrThrow({ where: { partidaId: p.id } });
    expect(signedAt.getTime()).toBeLessThan(completedAt!.getTime());
    expect(await waitingNames()).toEqual(["Carrera"]);
  });

  // Integrating a solicitud links the partida (a key share lock) and only then
  // locks its ledger to append the marker. Concluding in between must not deadlock.
  it("does not deadlock with a writer that upgrades from a key share lock", async () => {
    const p = await partida("Integrando");
    as(admin());
    const holding = gate(), release = gate();
    const writing = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "Partida" WHERE id = ${p.id} FOR KEY SHARE`;
      holding.open();
      await release.opened;
      await lockPartidaLedger(tx, p.id);
    });
    await holding.opened;
    const concluding = concludePartida(fd({ partidaId: p.id }));
    await pause(200);
    release.open();
    await Promise.all([writing, concluding]);
    expect((await prisma.partida.findUniqueOrThrow({ where: { id: p.id } })).completedAt).toBeInstanceOf(Date);
  });
});
