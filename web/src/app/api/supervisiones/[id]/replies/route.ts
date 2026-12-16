import { requireFreshSession } from "@/lib/auth/session";
import { isCrossOriginRequest } from "@/lib/request-origin";
import { getDict } from "@/i18n/server";
import { supervisionError } from "@/lib/supervision/http";
import { replyToSupervision } from "@/lib/supervision/reply";
import { revalidatePath } from "next/cache";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { t } = await getDict();
  if (isCrossOriginRequest(req)) {
    return Response.json({ error: t.serverErrors.unauthorized, errorCode: "forbidden" }, { status: 403 });
  }
  const { id } = await ctx.params;
  let user;
  try {
    user = await requireFreshSession();
  } catch (error) {
    const forbidden = error instanceof Error && error.message === "Forbidden";
    return Response.json({ error: t.serverErrors.unauthorized, errorCode: forbidden ? "forbidden" : "session_expired" }, { status: forbidden ? 403 : 401 });
  }
  try {
    const body = (await req.json()) as { text?: unknown };
    const reply = await replyToSupervision(user, id, typeof body.text === "string" ? body.text : "");
    revalidatePath("/app/projects", "layout");
    return Response.json({ id: reply.id });
  } catch (error) {
    return supervisionError(error, "supervision-reply");
  }
}
