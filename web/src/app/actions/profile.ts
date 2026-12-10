"use server";
import { prisma } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { Role } from "@prisma/client";
import { storage } from "@/lib/storage";
import { uploadBrandedImage } from "@/lib/storage/image-upload";
import { removeReplacedObject } from "@/lib/storage/remove-replaced";
import { writeAudit } from "@/lib/audit/log";
import { requireFreshSession } from "@/lib/auth/session";
import { UserError } from "@/lib/errors/user-error";
import { formResult, type FormError } from "@/lib/errors/form-result";

const ADMIN_ROLES: Role[] = [Role.ADMIN, Role.MANAGER];

type ProfileTarget = { id: string };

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
  let phone: string | null | undefined;
  if (formData.has("phone")) {
    const trimmed = String(formData.get("phone") ?? "").trim();
    if (trimmed.length > 30) throw new UserError("phoneTooLong");
    phone = trimmed || null;
  }

  let photoKey: string | undefined;
  const photo = formData.get("photo");
  if (photo instanceof File && photo.size > 0) {
    photoKey = await uploadBrandedImage(photo, storage);
  }

  let signatureKey: string | undefined;
  const signature = formData.get("signature");
  if (signature instanceof File && signature.size > 0) {
    // Firma contract: PNG with transparent/white background (architect requirement).
    signatureKey = await uploadBrandedImage(signature, storage, { pngOnly: true });
  }

  if (name === undefined && phone === undefined && photoKey === undefined && signatureKey === undefined) {
    return false;
  }

  let replacedPhotoKey: string | null = null;
  let replacedSignatureKey: string | null = null;
  const changed = await prisma.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<
      Array<{
        name: string;
        phone: string | null;
        photoKey: string | null;
        signatureKey: string | null;
        disabledAt: Date | null;
      }>
    >`SELECT "name", "phone", "photoKey", "signatureKey", "disabledAt" FROM "User" WHERE "id" = ${target.id} FOR UPDATE`;
    if (!locked || locked.disabledAt) throw new Error("Forbidden");

    const data: { name?: string; phone?: string | null; photoKey?: string; signatureKey?: string } = {};
    if (name !== undefined && name !== locked.name) data.name = name;
    if (phone !== undefined && phone !== locked.phone) data.phone = phone;
    if (photoKey !== undefined) data.photoKey = photoKey;
    if (signatureKey !== undefined) data.signatureKey = signatureKey;

    if (Object.keys(data).length === 0) return false;

    // Distinguish first-time vs replacement firma for the audit trail (WS2C)
    // from the locked row so concurrent first-time uploads serialize cleanly.
    const signatureAction: "signature.added" | "signature.replaced" | null =
      signatureKey !== undefined
        ? (locked.signatureKey ? "signature.replaced" : "signature.added")
        : null;

    const displayName = data.name ?? locked.name;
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
    if (photoKey !== undefined && locked.photoKey && locked.photoKey !== photoKey) replacedPhotoKey = locked.photoKey;
    if (signatureKey !== undefined && locked.signatureKey && locked.signatureKey !== signatureKey) {
      replacedSignatureKey = locked.signatureKey;
    }
    return true;
  });

  // After commit: drop the replaced objects. A firma snapshotted on an informe
  // (Informe.requesterSignatureKey) is still needed to render that PDF, so keep it.
  await removeReplacedObject(replacedPhotoKey, "applyProfileChanges");
  if (replacedSignatureKey) {
    const inUse = await prisma.informe.count({ where: { requesterSignatureKey: replacedSignatureKey } });
    if (inUse === 0) await removeReplacedObject(replacedSignatureKey, "applyProfileChanges");
  }
  return changed;
}

/** Set a member's phone, photo and/or firma. ADMIN/MANAGER, same company. */
export async function updateUserProfile(formData: FormData) {
  const actor = await requireFreshSession();
  if (!ADMIN_ROLES.includes(actor.role)) throw new Error("Forbidden");

  const userId = String(formData.get("userId"));
  const target = await prisma.user.findFirst({ where: { id: userId, companyId: actor.companyId } });
  if (!target || target.role === Role.SUPERADMIN || target.disabledAt) throw new Error("Forbidden");
  if (actor.role === Role.MANAGER && target.role === Role.ADMIN) throw new Error("Forbidden");

  if (await applyProfileChanges(actor, target, formData)) {
    revalidatePath("/app/admin");
    revalidatePath("/app/settings");
  }
}

/**
 * Set the signed-in user's own name, phone, photo and/or firma. Any role. The
 * target is always the caller: a posted userId is ignored.
 */
export async function updateOwnProfile(formData: FormData) {
  const actor = await requireFreshSession();
  const target = await prisma.user.findFirst({
    where: { id: actor.id, companyId: actor.companyId },
    select: { id: true },
  });
  if (!target) throw new Error("Forbidden");

  let name: string | undefined;
  if (formData.has("name")) {
    name = String(formData.get("name") ?? "")
      .replace(/\p{Cf}/gu, "")
      .replace(/[\p{Cc}\s]+/gu, " ")
      .trim();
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

  const previousSealKey = await prisma.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<Array<{ sealKey: string | null }>>`
      SELECT "sealKey" FROM "Company" WHERE "id" = ${actor.companyId} FOR UPDATE`;
    await tx.company.update({ where: { id: actor.companyId }, data: { sealKey } });
    await writeAudit(tx, {
      companyId: actor.companyId,
      actorId: actor.id,
      action: "company.seal_update",
      targetType: "Company",
      targetId: actor.companyId,
      summary: "Sello de la compañía actualizado",
    });
    return locked?.sealKey ?? null;
  });
  if (previousSealKey && previousSealKey !== sealKey) await removeReplacedObject(previousSealKey, "updateCompanySeal");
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
