import { storage } from "@/lib/storage";
import { attachmentKindForType } from "@/lib/storage/mime";
import { SIZE_CAP } from "@/lib/registro/upload";
import { issueUploadGrant } from "@/lib/uploads/grant";
import { requireFreshSession } from "@/lib/auth/session";
import { isCrossOriginRequest } from "@/lib/request-origin";
import { canAccessProject } from "@/lib/authz/projects";
import { rateLimit } from "@/lib/auth/rate-limit";
import { getDict } from "@/i18n/server";

const PRESIGN_MAX_PER_HOUR = 60;
const PRESIGN_WINDOW_MS = 60 * 60 * 1000;

// Netlify buffers function request bodies at ~6 MB (≈4.4 MB effective after
// encoding), so any upload routed through a server action 413s before the app
// runs — far below the app's own per-type caps. This route lets the browser
// upload straight to object storage instead: it validates project access, type,
// and size, has the storage driver presign a PUT, and issues an HMAC grant
// bound to (userId, projectId, key, fileType) that registerDocument requires
// before recording the key. When the driver can't presign (local disk in dev),
// the client falls back to the server-action path.

export async function POST(req: Request) {
  const { t } = await getDict();
  if (isCrossOriginRequest(req)) return Response.json({ error: t.serverErrors.unauthorized }, { status: 403 });
  let user;
  try {
    user = await requireFreshSession();
  } catch (error) {
    const forbidden = error instanceof Error && error.message === "Forbidden";
    return Response.json({ error: t.serverErrors.unauthorized }, { status: forbidden ? 403 : 401 });
  }

  let contentType = "", size = NaN, projectId = "";
  try {
    const body = (await req.json()) as { contentType?: unknown; size?: unknown; projectId?: unknown };
    contentType = String(body.contentType ?? "");
    size = Number(body.size);
    projectId = typeof body.projectId === "string" ? body.projectId.trim() : "";
  } catch {
    return Response.json({ error: t.serverErrors.invalidRequest }, { status: 400 });
  }

  if (!projectId) return Response.json({ error: t.serverErrors.invalidRequest }, { status: 400 });

  const kind = attachmentKindForType(contentType);
  if (!kind) return Response.json({ error: t.serverErrors.fileType }, { status: 415 });
  if (!Number.isInteger(size) || size <= 0) return Response.json({ error: t.serverErrors.invalidRequest }, { status: 400 });
  if (size > SIZE_CAP[kind]) return Response.json({ error: t.serverErrors.fileTooBig }, { status: 413 });

  if (await rateLimit(`presign:${user.id}`, PRESIGN_MAX_PER_HOUR, PRESIGN_WINDOW_MS)) {
    return Response.json({ error: t.serverErrors.tooManyAttempts }, { status: 429 });
  }

  const allowed = await canAccessProject(
    { id: user.id, companyId: user.companyId, role: user.role },
    projectId,
  );
  if (!allowed) return Response.json({ error: t.serverErrors.unauthorized }, { status: 403 });

  if (typeof storage.presignPut !== "function") return Response.json({ direct: false });

  try {
    const { url, key } = await storage.presignPut({ contentType, size });
    const grant = issueUploadGrant(user.id, projectId, key, kind);
    return Response.json({ direct: true, url, key, fileType: grant.fileType, exp: grant.exp, token: grant.token });
  } catch (error) {
    console.error("[uploads/presign]", error);
    return Response.json({ error: t.serverErrors.uploadFailed }, { status: 502 });
  }
}
