"use server";

import { revalidatePath } from "next/cache";
import { requireFreshSession } from "@/lib/auth/session";
import { markAllAccessibleProjectsSeen, touchProjectSeen } from "@/lib/activity/seen";

/** Mark every active site the signed-in user can access as seen up to now. */
export async function markAllSitesSeen(): Promise<void> {
  const user = await requireFreshSession();
  await markAllAccessibleProjectsSeen({
    id: user.id,
    companyId: user.companyId,
    role: user.role,
  });
  revalidatePath("/app");
  revalidatePath("/app/obras");
}

/** Mark one accessible site as seen up to now (form-driven). */
export async function markSiteSeen(formData: FormData): Promise<void> {
  const user = await requireFreshSession();
  const projectId = String(formData.get("projectId") ?? "").trim();
  if (!projectId) return;
  await touchProjectSeen(
    { id: user.id, companyId: user.companyId, role: user.role },
    projectId,
  );
  revalidatePath("/app");
  revalidatePath("/app/obras");
}
