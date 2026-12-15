import { describe, expect, it } from "vitest";
import { Role } from "@prisma/client";
import { canViewSignature, signatureAccessWhere, signatureViewableRoles } from "@/lib/authz/signatures";

const as = (id: string, role: Role) => ({ id, role });

describe("firma visibility follows who may manage the member", () => {
  it("ADMIN sees every non-SUPERADMIN firma, never a SUPERADMIN's", () => {
    const admin = as("a", Role.ADMIN);
    for (const role of [Role.ADMIN, Role.MANAGER, Role.SUPERVISOR, Role.RESIDENT]) {
      expect(canViewSignature(admin, as("t", role))).toBe(true);
    }
    expect(canViewSignature(admin, as("t", Role.SUPERADMIN))).toBe(false);
  });

  it("MANAGER cannot see an ADMIN's or SUPERADMIN's firma", () => {
    const manager = as("m", Role.MANAGER);
    expect(canViewSignature(manager, as("t", Role.ADMIN))).toBe(false);
    expect(canViewSignature(manager, as("t", Role.SUPERADMIN))).toBe(false);
    for (const role of [Role.MANAGER, Role.SUPERVISOR, Role.RESIDENT]) {
      expect(canViewSignature(manager, as("t", role))).toBe(true);
    }
  });

  it("field roles see only their own firma", () => {
    for (const role of [Role.SUPERVISOR, Role.RESIDENT]) {
      expect(signatureViewableRoles(role)).toEqual([]);
      expect(canViewSignature(as("me", role), as("me", role))).toBe(true);
      expect(canViewSignature(as("me", role), as("peer", Role.RESIDENT))).toBe(false);
    }
  });

  it("everyone sees their own firma, ADMIN included", () => {
    expect(canViewSignature(as("a", Role.ADMIN), as("a", Role.ADMIN))).toBe(true);
  });

  it("builds a company-scoped query that allows self or a manageable role", () => {
    expect(signatureAccessWhere({ id: "m", companyId: "co", role: Role.MANAGER }, "k.png")).toEqual({
      companyId: "co",
      signatureKey: "k.png",
      OR: [{ id: "m" }, { role: { in: [Role.MANAGER, Role.SUPERVISOR, Role.RESIDENT] } }],
    });
  });
});
