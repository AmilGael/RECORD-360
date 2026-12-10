import { Role, type Prisma } from "@prisma/client";

type Viewer = { id: string; companyId: string; role: Role };

/**
 * Roles whose firma a viewer may see besides their own. Mirrors who may manage
 * a member's profile (updateUserProfile): ADMIN/MANAGER only, never a SUPERADMIN
 * target, and a MANAGER never an ADMIN.
 */
export function signatureViewableRoles(viewerRole: Role): Role[] {
  if (viewerRole === Role.ADMIN) return [Role.ADMIN, Role.MANAGER, Role.SUPERVISOR, Role.RESIDENT];
  if (viewerRole === Role.MANAGER) return [Role.MANAGER, Role.SUPERVISOR, Role.RESIDENT];
  return [];
}

export function canViewSignature(viewer: { id: string; role: Role }, target: { id: string; role: Role }): boolean {
  return viewer.id === target.id || signatureViewableRoles(viewer.role).includes(target.role);
}

/** Prisma filter for the user whose firma is `signatureKey`, limited to what the viewer may see. */
export function signatureAccessWhere(viewer: Viewer, signatureKey: string): Prisma.UserWhereInput {
  return {
    companyId: viewer.companyId,
    signatureKey,
    OR: [{ id: viewer.id }, { role: { in: signatureViewableRoles(viewer.role) } }],
  };
}
