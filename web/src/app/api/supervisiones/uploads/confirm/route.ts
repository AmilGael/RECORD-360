import { requireFreshSession } from "@/lib/auth/session";
import { isCrossOriginRequest } from "@/lib/request-origin";
import { getDict } from "@/i18n/server";
import { confirmSupervisionPhotos } from "@/lib/supervision/confirm";
import { errorCodeFor, supervisionError } from "@/lib/supervision/http";
import { toUserMessage } from "@/lib/errors/user-error";

export async function POST(req: Request) {
  const { t } = await getDict();
  if (isCrossOriginRequest(req)) {
    return Response.json({ error: t.serverErrors.unauthorized, errorCode: "forbidden" }, { status: 403 });
  }
  let user;
  try {
    user = await requireFreshSession();
  } catch (error) {
    const forbidden = error instanceof Error && error.message === "Forbidden";
    return Response.json({ error: t.serverErrors.unauthorized, errorCode: forbidden ? "forbidden" : "session_expired" }, { status: forbidden ? 403 : 401 });
  }
  try {
    const body = (await req.json()) as { projectId?: unknown; idempotencyKey?: unknown; clientPhotoIds?: unknown };
    const ids = Array.isArray(body.clientPhotoIds) ? body.clientPhotoIds.map((id) => String(id)) : [];
    const result = await confirmSupervisionPhotos(user, {
      projectId: typeof body.projectId === "string" ? body.projectId : "",
      idempotencyKey: typeof body.idempotencyKey === "string" ? body.idempotencyKey : "",
      clientPhotoIds: ids,
    });
    if (!result.ok) {
      return Response.json(
        {
          error: toUserMessage(result.error, t, "supervision-confirm"),
          errorCode: errorCodeFor(result.error.key),
          clientPhotoId: result.clientPhotoId,
        },
        { status: 400 },
      );
    }
    return Response.json({ ok: true });
  } catch (error) {
    return supervisionError(error, "supervision-confirm");
  }
}
