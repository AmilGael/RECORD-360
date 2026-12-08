"use server";
import { prisma } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { Role } from "@prisma/client";
import { storage } from "@/lib/storage";
import { uploadBrandedImage } from "@/lib/storage/image-upload";
import { writeAudit } from "@/lib/audit/log";
import { requireFreshSession } from "@/lib/auth/session";
import { UserError } from "@/lib/errors/user-error";
import { formResult, type FormError } from "@/lib/errors/form-result";

const ADMIN_ROLES: Role[] = [Role.ADMIN, Role.MANAGER];

type ProfileTarget = { id: string; name: string; signatureKey: string | null };

/**
 * Shared body of the member and self-service profile actions: phone, photo and
 * firma parsing, the added/replaced decision, and the update plus both audit
 * rows in one transaction. `name` is only passed by the self-service action.
 */
async function applyProfileChanges(
  actor: { id: string; companyId: string },
  target: ProfileTarget,
  formData: FormData,
  name?: string,
): Promise<boolean> {
  const data: { name?: string; phone?: string | null; photoKey?: string; signatureKey?: string } = {};

  if (name !== undefined) data.name = name;
  if (formData.has("phone")) {
    const phone = String(formData.get("phone") ?? "").trim();
    if (phone.length > 30) throw new UserError("phoneTooLong");
    data.phone = phone || null;
  }
  const photo = formData.get("photo");
  if (photo instanceof File && photo.size > 0) {
    data.photoKey = await uploadBrandedImage(photo, storage);
  }
  // Distinguish first-time vs replacement firma for the audit trail (WS2C):
  // decide BEFORE the update, from the pre-update target row.
  let signatureAction: "signature.added" | "signature.replaced" | null = null;
  const signature = formData.get("signature");
  if (signature instanceof File && signature.size > 0) {
    // Firma contract: PNG with transparent/white background (architect requirement).
    data.signatureKey = await uploadBrandedImage(signature, storage, { pngOnly: true });
    signatureAction = target.signatureKey ? "signature.replaced" : "signature.added";
  }
  if (Object.keys(data).length === 0) return false;

  const displayName = data.name ?? target.name;
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: target.id }, data });
    await writeAudit(tx, {
      companyId: actor.companyId,
      actorId: actor.id,
      action: "user.profile_update",
      targetType: "User",
      targetId: target.id,
      summary: `Perfil actualizado: ${displayName}`,
    });
    if (signatureAction) {
      await writeAudit(tx, {
        companyId: actor.companyId,
        actorId: actor.id,
        action: signatureAction,
        targetType: "User",
        targetId: target.id,
        summary: signatureAction === "signature.added"
          ? `Firma registrada: ${displayName}`
          : `Firma reemplazada: ${displayName}`,
      });
    }
  });
  return true;
}

/** Set a member's phone, photo and/or firma. ADMIN/MANAGER, same company. */
export async function updateUserProfile(formData: FormData) {
  const actor = await requireFreshSession();
  if (!ADMIN_ROLES.includes(actor.role)) throw new Error("Forbidden");

  const userId = String(formData.get("userId"));
  const target = await prisma.user.findFirst({ where: { id: userId, companyId: actor.companyId } });
  if (!target) throw new Error("Forbidden");

  if (await applyProfileChanges(actor, target, formData)) revalidatePath("/app/admin");
}

/**
 * Set the signed-in user's own name, phone, photo and/or firma. Any role. The
 * target is always the caller: a posted userId is ignored.
 */
export async function updateOwnProfile(formData: FormData) {
  const actor = await requireFreshSession();
  const target = await prisma.user.findFirst({
    where: { id: actor.id, companyId: actor.companyId },
    select: { id: true, name: true, signatureKey: true },
  });
  if (!target) throw new Error("Forbidden");

  let name: string | undefined;
  if (formData.has("name")) {
    name = String(formData.get("name") ?? "").trim();
    if (!name) throw new UserError("nameRequired");
    if (name.length > 80) throw new UserError("nameTooLong");
  }

  if (await applyProfileChanges(actor, target, formData, name)) {
    revalidatePath("/app/settings");
    revalidatePath("/app", "layout");
  }
}

/** Upload the company seal (PNG, transparent/white). ADMIN only — it lands on legal reports. */
export async function updateCompanySeal(formData: FormData) {
  const actor = await requireFreshSession();
  if (actor.role !== Role.ADMIN) throw new Error("Forbidden");

  const seal = formData.get("seal");
  if (!(seal instanceof File) || seal.size === 0) throw new UserError("selectPng");
  const sealKey = await uploadBrandedImage(seal, storage, { pngOnly: true });

  await prisma.$transaction(async (tx) => {
    await tx.company.update({ where: { id: actor.companyId }, data: { sealKey } });
    await writeAudit(tx, {
      companyId: actor.companyId,
      actorId: actor.id,
      action: "company.seal_update",
      targetType: "Company",
      targetId: actor.companyId,
      summary: "Sello de la compañía actualizado",
    });
  });
  revalidatePath("/app/admin");
  revalidatePath("/app/settings");
}

export async function updateUserProfileForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("updateUserProfile", () => updateUserProfile(formData));
}

export async function updateOwnProfileForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("updateOwnProfile", () => updateOwnProfile(formData));
}

export async function updateCompanySealForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("updateCompanySeal", () => updateCompanySeal(formData));
}
