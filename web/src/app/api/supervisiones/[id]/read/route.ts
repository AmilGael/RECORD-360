import { requireFreshSession } from "@/lib/auth/session";
import { isCrossOriginRequest } from "@/lib/request-origin";
import { getDict } from "@/i18n/server";
import { markSupervisionRead } from "@/lib/supervision/read";

/** Opening the detail calls this once. The list does not. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { t } = await getDict();
  if (isCrossOriginRequest(req)) {
    return Response.json({ error: t.serverErrors.unauthorized }, { status: 403 });
  }
  const { id } = await ctx.params;
  let user;
  try {
    user = await requireFreshSession();
  } catch (error) {
    const forbidden = error instanceof Error && error.message === "Forbidden";
    return Response.json({ error: t.serverErrors.unauthorized }, { status: forbidden ? 403 : 401 });
  }
  const ok = await markSupervisionRead(user, id);
  if (!ok) return new Response(null, { status: 404 });
  return Response.json({ ok: true });
}
