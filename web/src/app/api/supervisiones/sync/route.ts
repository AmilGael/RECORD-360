import type { SupervisionPriority } from "@prisma/client";
import { requireFreshSession } from "@/lib/auth/session";
import { isCrossOriginRequest } from "@/lib/request-origin";
import { getDict } from "@/i18n/server";
import { sweepExpiredStaging } from "@/lib/supervision/cleanup";
import { supervisionError } from "@/lib/supervision/http";
import { syncSupervision, type SyncObservationInput } from "@/lib/supervision/sync";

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
      startedAt?: unknown;
      clientCapturedAt?: unknown;
      observations?: unknown;
    };
    const observations = Array.isArray(body.observations) ? body.observations as SyncObservationInput[] : [];
    const result = await syncSupervision(user, {
      projectId: typeof body.projectId === "string" ? body.projectId : "",
      idempotencyKey: typeof body.idempotencyKey === "string" ? body.idempotencyKey : "",
      startedAt: typeof body.startedAt === "string" ? body.startedAt : "",
      clientCapturedAt: typeof body.clientCapturedAt === "string" ? body.clientCapturedAt : "",
      observations: observations.map((observation) => ({
        segmentId: typeof observation?.segmentId === "string" && observation.segmentId ? observation.segmentId : null,
        priority: observation?.priority as SupervisionPriority,
        description: typeof observation?.description === "string" ? observation.description : "",
        photos: Array.isArray(observation?.photos)
          ? observation.photos.map((photo) => ({ clientPhotoId: String(photo?.clientPhotoId ?? "") }))
          : [],
      })),
    });
    if (!result.ok) {
      return Response.json(
        { error: t.serverErrors.supervisionNotReady, errorCode: "not_ready", missing: result.missing },
        { status: 409 },
      );
    }
    return Response.json({ id: result.id, created: result.created });
  } catch (error) {
    return supervisionError(error, "supervision-sync");
  }
}
