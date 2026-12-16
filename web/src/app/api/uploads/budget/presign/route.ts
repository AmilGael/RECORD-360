import { prisma } from "@/lib/db";
import { storage } from "@/lib/storage";
import { budgetKindForType } from "@/lib/storage/mime";
import { SIZE_CAP } from "@/lib/registro/upload";
import { issueUploadGrant } from "@/lib/uploads/grant";
import { requireFreshSession } from "@/lib/auth/session";
import { isCrossOriginRequest } from "@/lib/request-origin";
import { canManageProjectStructure } from "@/lib/authz/projects";
import { rateLimit } from "@/lib/auth/rate-limit";
import { getDict } from "@/i18n/server";

const PRESIGN_MAX_PER_HOUR = 60;
const PRESIGN_WINDOW_MS = 60 * 60 * 1000;

/** Presign a budget spreadsheet. The general upload route stays closed to these types. */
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

  let contentType = "";
  let size = NaN;
  let projectId = "";
  try {
    const body = (await req.json()) as { contentType?: unknown; size?: unknown; projectId?: unknown };
    contentType = String(body.contentType ?? "");
    size = Number(body.size);
    projectId = typeof body.projectId === "string" ? body.projectId.trim() : "";
  } catch {
    return Response.json({ error: t.serverErrors.invalidRequest }, { status: 400 });
  }

  if (!projectId || !budgetKindForType(contentType)) {
    return Response.json({ error: t.serverErrors.budgetFileType }, { status: 415 });
  }
  if (!Number.isInteger(size) || size <= 0) return Response.json({ error: t.serverErrors.invalidRequest }, { status: 400 });
  if (size > SIZE_CAP.SPREADSHEET) return Response.json({ error: t.serverErrors.budgetFileTooBig }, { status: 413 });

  if (await rateLimit(`budget-presign:${user.id}`, PRESIGN_MAX_PER_HOUR, PRESIGN_WINDOW_MS)) {
    return Response.json({ error: t.serverErrors.tooManyAttempts }, { status: 429 });
  }

  const allowed = await canManageProjectStructure(
    { id: user.id, companyId: user.companyId, role: user.role },
    projectId,
  );
  if (!allowed) return Response.json({ error: t.serverErrors.unauthorized }, { status: 403 });

  const project = await prisma.project.findFirst({
    where: { id: projectId, companyId: user.companyId },
    select: { archivedAt: true },
  });
  if (!project) return Response.json({ error: t.serverErrors.unauthorized }, { status: 403 });
  if (project.archivedAt) return Response.json({ error: t.serverErrors.archivedObra }, { status: 403 });

  if (typeof storage.presignPut !== "function") return Response.json({ direct: false });

  try {
    const { url, key } = await storage.presignPut({ contentType, size });
    const grant = issueUploadGrant(user.id, projectId, key, "SPREADSHEET");
    return Response.json({ direct: true, url, key, fileType: grant.fileType, exp: grant.exp, token: grant.token });
  } catch (error) {
    console.error("[uploads/budget/presign]", error);
    return Response.json({ error: t.serverErrors.uploadFailed }, { status: 502 });
  }
}
