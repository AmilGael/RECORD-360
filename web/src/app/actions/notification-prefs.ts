"use server";
import { prisma } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { writeAudit } from "@/lib/audit/log";
import { requireFreshSession } from "@/lib/auth/session";
import { formResult, type FormError } from "@/lib/errors/form-result";
import { MUTABLE_EVENT_KEYS } from "@/lib/notifications/events";

/**
 * Save which activity events the signed-in user has muted. The form posts one
 * `muted` value per checked box; anything outside MUTABLE_EVENT_KEYS is dropped,
 * so action items and user.archived can never be muted. Only ever touches the
 * signed-in user, whatever else the form posts.
 */
export async function updateNotificationPrefs(formData: FormData): Promise<void> {
  const actor = await requireFreshSession();
  const posted = new Set(formData.getAll("muted").map(String));
  const muted = MUTABLE_EVENT_KEYS.filter((k) => posted.has(k));

  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: actor.id }, data: { mutedEventKeys: muted } });
    await writeAudit(tx, {
      companyId: actor.companyId,
      actorId: actor.id,
      action: "user.notification_prefs_update",
      targetType: "User",
      targetId: actor.id,
      summary: `Notificaciones silenciadas actualizadas: ${actor.name}`,
      metadata: { muted },
    });
  });
  revalidatePath("/app/settings");
}

export async function updateNotificationPrefsForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("updateNotificationPrefs", () => updateNotificationPrefs(formData));
}
