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
  // Do NOT call revalidatePath here: this runs from a client mount effect on
  // project/partida pages. Calling revalidatePath inside a Server Action
  // instructs Next.js 15 to purge the entire client Router Cache and re-prefetch
  // sidebar links, which fails with console errors when a field user goes
  // offline immediately after opening a partida. /app is a dynamic route
  // (staleTimes.dynamic = 0) so returning to /app always reads fresh data.
  return touchProjectSeen(
    { id: user.id, companyId: user.companyId, role: user.role },
    id,
  );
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
