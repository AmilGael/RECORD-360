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

/**
 * Record a real browser visit to one active accessible site.
 * Invoked from `<MarkSiteSeen />` on client mount (never during RSC render/prefetch).
 * Re-verifies access via `projectAccessWhere` + `archivedAt: null` and is a
 * no-op for archived or inaccessible projects.
 */
export async function recordSiteVisit(projectId: string): Promise<boolean> {
  const user = await requireFreshSession();
  const id = typeof projectId === "string" ? projectId.trim() : "";
  if (!id) return false;
  const updated = await touchProjectSeen(
    { id: user.id, companyId: user.companyId, role: user.role },
    id,
  );
  if (updated) {
    revalidatePath("/app", "page");
  }
  return updated;
}

/** Mark one accessible site as seen up to now (form-driven). */
export async function markSiteSeen(formData: FormData): Promise<void> {
  const user = await requireFreshSession();
  const projectId = String(formData.get("projectId") ?? "").trim();
  if (!projectId) return;
  const updated = await touchProjectSeen(
    { id: user.id, companyId: user.companyId, role: user.role },
    projectId,
  );
  if (updated) {
    revalidatePath("/app", "page");
    revalidatePath("/app/obras", "page");
  }
}
