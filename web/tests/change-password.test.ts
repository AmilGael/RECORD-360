import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";

const authMock = vi.hoisted(() => vi.fn());
const signOutMock = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: authMock, signOut: signOutMock }));

import { changeOwnPassword } from "@/app/actions/account";
import { dictionaries } from "@/i18n/dictionaries";
import { rejectedText } from "./helpers/user-message";
import { requireFreshSession } from "@/lib/auth/session";
import { rateLimitReset } from "@/lib/auth/rate-limit";

let companyId = "", userId = "";
const tag = `change-pw-${Date.now()}-${Math.random().toString(16).slice(2)}`;

function fd(obj: Record<string, string>) {
  const form = new FormData();
  for (const [key, value] of Object.entries(obj)) form.set(key, value);
  return form;
}
function call(currentPassword: string, password: string, confirm = password) {
  return changeOwnPassword(fd({ currentPassword, password, confirm }));
}

beforeAll(async () => {
  companyId = (await prisma.company.create({ data: { name: tag } })).id;
  userId = (await prisma.user.create({
    data: {
      email: `${tag}@example.com`, name: "Password User", role: "ADMIN", companyId,
      passwordHash: await bcrypt.hash("old-password-123", 10),
    },
  })).id;
  authMock.mockResolvedValue({ user: { id: userId, companyId, role: "ADMIN" } });
});

afterAll(async () => {
  await rateLimitReset(`pwchange:${userId}`);
  await prisma.auditLog.deleteMany({ where: { companyId } });
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.company.deleteMany({ where: { id: companyId } });
  await prisma.$disconnect();
});

describe("changeOwnPassword", () => {
  it("changes the password when the current one is right", async () => {
    await call("old-password-123", "new-password-456");
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(await bcrypt.compare("new-password-456", user.passwordHash!)).toBe(true);
    expect(await prisma.auditLog.count({ where: { targetId: userId, action: "user.password_changed" } })).toBe(1);
    // Every session is revoked, this one included, and the user is sent to log in again.
    expect(user.sessionVersion).toBe(1);
    expect(signOutMock).toHaveBeenCalledWith({ redirectTo: "/login?reset=1" });
    await expect(requireFreshSession()).rejects.toThrow(/Forbidden/);
    // Later cases act as a fresh session issued after the change.
    authMock.mockResolvedValue({ user: { id: userId, companyId, role: "ADMIN", sessionVersion: 1 } });
  });

  it("rejects a wrong current password and keeps the old hash", async () => {
    const before = (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).passwordHash;
    expect(await rejectedText(call("wrong-password-123", "another-password-456"))).toBeTruthy();
    const after = (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).passwordHash;
    expect(after).toBe(before);
  });

  it("rejects a new password under 12 characters", async () => {
    expect(await rejectedText(call("old-password-123", "short-pw"))).toBeTruthy();
  });

  it("rejects a confirmation that doesn't match", async () => {
    expect(await rejectedText(call("old-password-123", "new-password-456", "different-password-456"))).toBeTruthy();
  });

  it("rejects new passwords over 72 UTF-8 bytes and leaves the hash unchanged", async () => {
    const before = (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).passwordHash;

    expect(await rejectedText(call("new-password-456", "a".repeat(73)))).toBe(
      dictionaries.es.serverErrors.passwordTooLong,
    );
    expect(await rejectedText(call("new-password-456", "ñ".repeat(37)))).toBe(
      dictionaries.es.serverErrors.passwordTooLong,
    );

    const after = (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).passwordHash;
    expect(after).toBe(before);
  });

  it("rejects an oversized currentPassword (>1024 bytes) as wrongCurrentPassword", async () => {
    const before = (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).passwordHash;
    expect(await rejectedText(call("a".repeat(1025), "valid-new-password-123"))).toBe(
      dictionaries.es.serverErrors.wrongCurrentPassword,
    );
    const after = (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).passwordHash;
    expect(after).toBe(before);
  });

  it("caps current-password attempts at 5 per 15 minutes per user", async () => {
    await rateLimitReset(`pwchange:${userId}`);
    for (let i = 0; i < 5; i++) {
      expect(await rejectedText(call("wrong-password-123", "another-password-456"))).toBe(
        dictionaries.es.serverErrors.wrongCurrentPassword,
      );
    }
    // Even the right password is refused once the window is spent.
    expect(await rejectedText(call("new-password-456", "another-password-456"))).toBe(
      dictionaries.es.serverErrors.tooManyAttempts,
    );
    await rateLimitReset(`pwchange:${userId}`);
  });
});
