import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { dictionaries } from "@/i18n/dictionaries";

const authMock = vi.hoisted(() => vi.fn());
const revalidatePathMock = vi.hoisted(() => vi.fn());
const sendMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("@/lib/email", () => ({ mailer: { send: sendMock }, sendBestEffort: sendMock }));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));

import { updateUserEmail, updateUserEmailForm } from "@/app/actions/admin";
import { createActivationToken, createToken, verifyActivationToken, verifyToken } from "@/lib/auth/tokens";
import { TokenPurpose } from "@prisma/client";
import { rejectedText } from "./helpers/user-message";

const s = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
let companyId = "";
let otherCompanyId = "";
let adminId = "";
let managerId = "";
let residentId = "";
let unverifiedId = "";
let legacyMixedId = "";
let outsiderId = "";
let otherAdminId = "";

const initialResidentEmail = `res-${s}@x.do`;
const managerEmail = `mgr-${s}@x.do`;
const legacyMixedEmail = `Legacy.User-${s}@Obra.DO`;
const outsiderEmail = `out-${s}@x.do`;
const residentVerifiedAt = new Date("2026-01-15T12:00:00.000Z");

beforeAll(async () => {
  companyId = (await prisma.company.create({ data: { name: `Email Co ${s}` } })).id;
  otherCompanyId = (await prisma.company.create({ data: { name: `Email Other ${s}` } })).id;
  adminId = (
    await prisma.user.create({
      data: { email: `adm-${s}@x.do`, name: "Adm", role: "ADMIN", companyId, passwordHash: "x", emailVerifiedAt: new Date() },
    })
  ).id;
  managerId = (
    await prisma.user.create({
      data: { email: managerEmail, name: "Mgr", role: "MANAGER", companyId, passwordHash: "x", emailVerifiedAt: new Date() },
    })
  ).id;
  residentId = (
    await prisma.user.create({
      data: {
        email: initialResidentEmail,
        name: "Res",
        role: "RESIDENT",
        companyId,
        passwordHash: "x",
        emailVerifiedAt: residentVerifiedAt,
      },
    })
  ).id;
  unverifiedId = (
    await prisma.user.create({
      data: { email: `unv-${s}@x.do`, name: "Unv", role: "RESIDENT", companyId, passwordHash: null, emailVerifiedAt: null },
    })
  ).id;
  legacyMixedId = (
    await prisma.user.create({
      data: { email: legacyMixedEmail, name: "Legacy", role: "SUPERVISOR", companyId, passwordHash: "x", emailVerifiedAt: new Date() },
    })
  ).id;
  otherAdminId = (
    await prisma.user.create({
      data: { email: `adm2-${s}@x.do`, name: "Adm2", role: "ADMIN", companyId, passwordHash: "x", emailVerifiedAt: new Date() },
    })
  ).id;
  outsiderId = (
    await prisma.user.create({
      data: { email: outsiderEmail, name: "Out", role: "ADMIN", companyId: otherCompanyId, passwordHash: "x", emailVerifiedAt: new Date() },
    })
  ).id;
});

afterAll(async () => {
  await prisma.verificationToken.deleteMany({ where: { user: { companyId: { in: [companyId, otherCompanyId] } } } });
  await prisma.auditLog.deleteMany({ where: { companyId: { in: [companyId, otherCompanyId] } } });
  await prisma.user.deleteMany({ where: { companyId: { in: [companyId, otherCompanyId] } } });
  await prisma.company.deleteMany({ where: { id: { in: [companyId, otherCompanyId] } } });
});

function fd(obj: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(obj)) f.set(k, v);
  return f;
}

describe("updateUserEmail", () => {
  it("ADMIN changes a member's email, lowercased, keeps emailVerifiedAt, and audits old and new address", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const nextEmail = `nueva-${s}@obra.do`;
    await updateUserEmail(fd({ userId: residentId, email: `  Nueva-${s}@Obra.DO ` }));

    const u = await prisma.user.findUniqueOrThrow({ where: { id: residentId } });
    expect(u.email).toBe(nextEmail);
    expect(u.emailVerifiedAt?.toISOString()).toBe(residentVerifiedAt.toISOString());

    const audits = await prisma.auditLog.findMany({
      where: { targetId: residentId, action: "user.email_changed" },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0].summary).toContain(initialResidentEmail);
    expect(audits[0].summary).toContain(nextEmail);
  });

  it("keeps emailVerifiedAt null for an unactivated member", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const nextEmail = `unv-new-${s}@obra.do`;
    await updateUserEmail(fd({ userId: unverifiedId, email: nextEmail }));

    const u = await prisma.user.findUniqueOrThrow({ where: { id: unverifiedId } });
    expect(u.email).toBe(nextEmail);
    expect(u.emailVerifiedAt).toBeNull();
  });

  it("rejects an email another account uses, whatever the case", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    // Exact lowercase row in DB, submitted uppercased
    expect(
      await rejectedText(updateUserEmail(fd({ userId: residentId, email: managerEmail.toUpperCase() }))),
    ).toBe(dictionaries.es.serverErrors.emailUnavailable);

    // Mixed-case legacy row in DB, submitted lowercased
    expect(
      await rejectedText(updateUserEmail(fd({ userId: residentId, email: legacyMixedEmail.toLowerCase() }))),
    ).toBe(dictionaries.es.serverErrors.emailUnavailable);

    // Another company's user email, submitted uppercased: same answer as a same-company clash,
    // so the message does not reveal which company holds the address.
    expect(
      await rejectedText(updateUserEmail(fd({ userId: residentId, email: outsiderEmail.toUpperCase() }))),
    ).toBe(dictionaries.es.serverErrors.emailUnavailable);
  });

  it("rejects MANAGER", async () => {
    authMock.mockResolvedValue({ user: { id: managerId, companyId, role: "MANAGER" } });
    await expect(
      updateUserEmail(fd({ userId: residentId, email: `mgr-try-${s}@obra.do` })),
    ).rejects.toThrow(/Forbidden/);
  });

  it("rejects a member of another company", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    await expect(
      updateUserEmail(fd({ userId: outsiderId, email: `cross-${s}@obra.do` })),
    ).rejects.toThrow(/Forbidden/);
  });

  it("rejects an invalid email", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const before = (await prisma.user.findUniqueOrThrow({ where: { id: residentId } })).email;

    expect(await rejectedText(updateUserEmail(fd({ userId: residentId, email: "no-at-sign" })))).toBe(
      dictionaries.es.serverErrors.invalidEmail,
    );
    expect(await rejectedText(updateUserEmail(fd({ userId: residentId, email: "   " })))).toBe(
      dictionaries.es.serverErrors.invalidEmail,
    );

    const after = (await prisma.user.findUniqueOrThrow({ where: { id: residentId } })).email;
    expect(after).toBe(before);
  });

  it("is a no-op without writing another audit row when the email does not change", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const current = (await prisma.user.findUniqueOrThrow({ where: { id: residentId } })).email;
    const countBefore = await prisma.auditLog.count({
      where: { targetId: residentId, action: "user.email_changed" },
    });

    await updateUserEmail(fd({ userId: residentId, email: `  ${current.toUpperCase()}  ` }));

    const countAfter = await prisma.auditLog.count({
      where: { targetId: residentId, action: "user.email_changed" },
    });
    expect(countAfter).toBe(countBefore);
  });

  it("updateUserEmailForm returns localized error text on failure and null on success", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const dupErr = await updateUserEmailForm(null, fd({ userId: residentId, email: managerEmail.toUpperCase() }));
    expect(dupErr).toEqual({ error: dictionaries.es.serverErrors.emailUnavailable });

    const crossErr = await updateUserEmailForm(null, fd({ userId: residentId, email: outsiderEmail.toUpperCase() }));
    expect(crossErr).toEqual({ error: dictionaries.es.serverErrors.emailUnavailable });

    const ok = await updateUserEmailForm(null, fd({ userId: legacyMixedId, email: `legacy-fixed-${s}@obra.do` }));
    expect(ok).toBeNull();
    expect((await prisma.user.findUniqueOrThrow({ where: { id: legacyMixedId } })).email).toBe(
      `legacy-fixed-${s}@obra.do`,
    );
  });

  it("consumes outstanding ACTIVATION and PASSWORD_RESET tokens when the email changes", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const activationToken = await createActivationToken(unverifiedId);
    const resetToken = await createToken(residentId, TokenPurpose.PASSWORD_RESET);

    expect(await verifyActivationToken(activationToken)).toBeTruthy();
    expect(await verifyToken(resetToken, TokenPurpose.PASSWORD_RESET)).toBeTruthy();

    await updateUserEmail(fd({ userId: unverifiedId, email: `unv-revoked-${s}@obra.do` }));
    await updateUserEmail(fd({ userId: residentId, email: `res-revoked-${s}@obra.do` }));

    expect(await verifyActivationToken(activationToken)).toBeNull();
    expect(await verifyToken(resetToken, TokenPurpose.PASSWORD_RESET)).toBeNull();
  });

  it("refuses to move another admin's email, and changes nothing", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const before = await prisma.user.findUniqueOrThrow({ where: { id: otherAdminId } });

    sendMock.mockReset();
    expect(
      await rejectedText(updateUserEmail(fd({ userId: otherAdminId, email: `takeover-${s}@evil.do` }))),
    ).toBe(dictionaries.es.serverErrors.cannotChangeAdminEmail);
    expect(sendMock).not.toHaveBeenCalled();

    const after = await prisma.user.findUniqueOrThrow({ where: { id: otherAdminId } });
    expect(after.email).toBe(before.email);
    expect(after.sessionVersion).toBe(before.sessionVersion);
  });

  it("lets an admin change their own email without ending their own session", async () => {
    authMock.mockResolvedValue({ user: { id: otherAdminId, companyId, role: "ADMIN" } });
    sendMock.mockReset();
    const before = await prisma.user.findUniqueOrThrow({ where: { id: otherAdminId } });
    const nextEmail = `adm2-new-${s}@obra.do`;

    await updateUserEmail(fd({ userId: otherAdminId, email: nextEmail }));

    const after = await prisma.user.findUniqueOrThrow({ where: { id: otherAdminId } });
    expect(after.email).toBe(nextEmail);
    expect(after.sessionVersion).toBe(before.sessionVersion);
    // The old address still hears about it, without claiming sessions were closed.
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(sendMock.mock.calls[0][0].to).toBe(before.email);
    expect(sendMock.mock.calls[0][0].text).not.toContain("sesiones");
  });

  it("refuses an archived member", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    const archived = await prisma.user.create({
      data: { email: `arch-${s}@x.do`, name: "Arch", role: "RESIDENT", companyId, passwordHash: "x", emailVerifiedAt: new Date(), disabledAt: new Date() },
    });
    await expect(updateUserEmail(fd({ userId: archived.id, email: `arch-new-${s}@obra.do` }))).rejects.toThrow(/Forbidden/);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: archived.id } })).email).toBe(`arch-${s}@x.do`);
  });

  it("ends the member's sessions and tells the old address when an activated member's email moves", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    sendMock.mockReset();
    const before = await prisma.user.findUniqueOrThrow({ where: { id: residentId } });
    const nextEmail = `res-notice-${s}@obra.do`;

    await updateUserEmail(fd({ userId: residentId, email: nextEmail }));

    const after = await prisma.user.findUniqueOrThrow({ where: { id: residentId } });
    expect(after.sessionVersion).toBe(before.sessionVersion + 1);
    expect(sendMock).toHaveBeenCalledTimes(1);
    const msg = sendMock.mock.calls[0][0];
    expect(msg.to).toBe(before.email);
    expect(msg.text).toContain(nextEmail);
    expect(msg.text).toContain("Se cerraron tus sesiones abiertas.");
  });

  it("sends no notice for an unactivated member", async () => {
    authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
    sendMock.mockReset();

    await updateUserEmail(fd({ userId: unverifiedId, email: `unv-quiet-${s}@obra.do` }));

    expect(sendMock).not.toHaveBeenCalled();
  });
});
