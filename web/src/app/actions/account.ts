"use server";

import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { signOut } from "@/auth";
import { rateLimit } from "@/lib/auth/rate-limit";
import { requireFreshSession } from "@/lib/auth/session";
import { MIN_PASSWORD_LENGTH, validatePassword } from "@/lib/auth/password-policy";
import { writeAudit } from "@/lib/audit/log";
import { formResult, type FormError } from "@/lib/errors/form-result";
import { UserError } from "@/lib/errors/user-error";

const MAX_CURRENT_PASSWORD_BYTES = 1024;
const PWCHANGE_MAX = 5;
const PWCHANGE_WINDOW_MS = 15 * 60_000;

export async function changeOwnPassword(formData: FormData): Promise<void> {
  const actor = await requireFreshSession();
  const currentPassword = String(formData.get("currentPassword") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");

  const policy = validatePassword(password);
  if (!policy.ok) throw new UserError(policy.key, { min: MIN_PASSWORD_LENGTH });
  if (password !== confirm) throw new UserError("passwordMismatch");

  if (Buffer.byteLength(currentPassword, "utf8") > MAX_CURRENT_PASSWORD_BYTES) {
    throw new UserError("wrongCurrentPassword");
  }

  // Caps current-password guessing from a hijacked session.
  if (await rateLimit(`pwchange:${actor.id}`, PWCHANGE_MAX, PWCHANGE_WINDOW_MS)) {
    throw new UserError("tooManyAttempts");
  }

  const user = await prisma.user.findUnique({ where: { id: actor.id }, select: { passwordHash: true } });
  if (!user?.passwordHash || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
    throw new UserError("wrongCurrentPassword");
  }

  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.$transaction(async (tx) => {
    // Bumping sessionVersion revokes every session, including this one.
    const updated = await tx.user.update({
      where: { id: actor.id },
      data: { passwordHash, sessionVersion: { increment: 1 } },
    });
    await writeAudit(tx, {
      companyId: updated.companyId,
      actorId: actor.id,
      action: "user.password_changed",
      targetType: "User",
      targetId: actor.id,
      summary: `Contraseña cambiada: ${updated.email}`,
    });
  });
  // Reuses the login page's "?reset=1" notice ("Contraseña actualizada. Inicia sesión.").
  await signOut({ redirectTo: "/login?reset=1" });
}

export async function changeOwnPasswordForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("changeOwnPassword", () => changeOwnPassword(formData));
}

