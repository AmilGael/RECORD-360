import { requireFreshSession } from "@/lib/auth/session";
import { touchProjectSeen } from "@/lib/activity/seen";

/**
 * Records a real browser visit to an active accessible project.
 *
 * Implemented as a Route Handler (rather than a Server Action) because
 * `<MarkSiteSeen />` invokes it from a layout mount effect (`ProjectLayout` /
 * `PartidaLayout`). Calling a Server Action from a layout mount effect
 * dispatches onto Next.js 15's AppRouter `actionQueue` and can collide with a
 * streamed child `redirect()` (e.g. legacy tab-query links), triggering React
 * error #310 inside `AppRouter`. A plain `fetch` POST never touches the router
 * queue or client Router Cache.
 */
export async function POST(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireFreshSession();
    const { id } = await ctx.params;
    const projectId = typeof id === "string" ? id.trim() : "";
    if (!projectId) {
      return Response.json(
        { ok: false },
        { status: 400, headers: { "Cache-Control": "private, no-store" } },
      );
    }

    const ok = await touchProjectSeen(
      { id: user.id, companyId: user.companyId, role: user.role },
      projectId,
    );
    return Response.json(
      { ok },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    if (message === "Unauthorized") {
      return Response.json({ error: message }, { status: 401 });
    }
    if (message === "Forbidden") {
      return Response.json({ error: message }, { status: 403 });
    }
    console.error("[project seen]", e);
    return Response.json({ ok: false }, { status: 500 });
  }
}
