import { requireFreshSession } from "@/lib/auth/session";
import { isCrossOriginRequest } from "@/lib/request-origin";
import { getDict } from "@/i18n/server";
import { sweepExpiredStaging } from "@/lib/supervision/cleanup";
import { issueSupervisionGrant, type GrantPhotoInput } from "@/lib/supervision/grant";
import { supervisionError } from "@/lib/supervision/http";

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
    await sweepExpiredStaging();
    const body = (await req.json()) as {
      projectId?: unknown;
      idempotencyKey?: unknown;
      photos?: unknown;
    };
    const photos = Array.isArray(body.photos) ? body.photos as GrantPhotoInput[] : [];
    const granted = await issueSupervisionGrant(user, {
      projectId: typeof body.projectId === "string" ? body.projectId : "",
      idempotencyKey: typeof body.idempotencyKey === "string" ? body.idempotencyKey : "",
      photos: photos.map((photo) => ({
        clientPhotoId: String(photo?.clientPhotoId ?? ""),
        size: Number(photo?.size),
        pdfSize: Number(photo?.pdfSize),
      })),
    });
    return Response.json(granted);
  } catch (error) {
    return supervisionError(error, "supervision-grant");
  }
}
