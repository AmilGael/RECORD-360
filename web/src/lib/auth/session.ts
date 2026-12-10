import { cache } from "react";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { Role } from "@prisma/client";

export type FreshSessionUser = {
  id: string;
  companyId: string;
  role: Role;
  name: string;
  email: string;
};

/**
 * Verifies the JWT session against the database (active user, unchanged role
 * and company). Wrapped in React `cache()` so layouts and pages in the same
 * request share one lookup.
 */
export const requireFreshSession = cache(async (): Promise<FreshSessionUser> => {
  const session = await auth();
  const tokenUser = session?.user as
    | { id?: string; companyId?: string; role?: Role; sessionVersion?: number }
    | undefined;
  if (!tokenUser?.id || !tokenUser.companyId || !tokenUser.role) throw new Error("Unauthorized");

  const current = await prisma.user.findUnique({
    where: { id: tokenUser.id },
    select: {
      id: true,
      companyId: true,
      role: true,
      disabledAt: true,
      name: true,
      email: true,
      sessionVersion: true,
    },
  });
  if (!current) throw new Error("Unauthorized");
  if (current.disabledAt) throw new Error("Forbidden");
  // Revoked by a password reset/change or archiving; tokens from before sessionVersion count as 0.
  if (current.sessionVersion !== (tokenUser.sessionVersion ?? 0)) throw new Error("Forbidden");
  if (current.companyId !== tokenUser.companyId || current.role !== tokenUser.role) throw new Error("Forbidden");
  return current;
});
