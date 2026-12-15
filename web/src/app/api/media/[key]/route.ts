import { storage } from "@/lib/storage";
import { contentTypeForKey } from "@/lib/storage/mime";
import { Readable } from "node:stream";
import path from "node:path";
import { prisma } from "@/lib/db";
import { hasCompanyWideAccess, projectAccessWhere } from "@/lib/authz/projects";
import { requireFreshSession } from "@/lib/auth/session";

// Re-sent on every response (including 401/403/404) because /api/media is
// excluded from the global header rule in next.config.ts.
const BASE_SECURITY_HEADERS: Record<string, string> = {
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};

function spreadsheet(contentType: string): boolean {
  return contentType === "text/csv"
    || contentType === "application/vnd.ms-excel"
    || contentType.includes("spreadsheet");
}

function errorResponse(body: string, status: number): Response {
  return new Response(body, { status, headers: BASE_SECURITY_HEADERS });
}

// SECURITY: media is served inline on the first-party origin. The Content-Type
// comes from the stored extension (which put() derives from a validated MIME
// allowlist — image/pdf/video/audio; SVG and other executable types excluded),
// with nosniff + a locked-down CSP so nothing is sniffed or executed as script.
export async function GET(_req: Request, ctx: { params: Promise<{ key: string }> }) {
  const { key } = await ctx.params;
  const safeKey = path.basename(key); // prevent path traversal
  const contentType = contentTypeForKey(safeKey);
  if (!contentType) return errorResponse("Not found", 404);

  try {
    // Auth gate: reject unauthenticated requests before touching storage,
    // so we don't leak whether the key exists.
    const user = await requireFreshSession();
    const sessionUser = { id: user.id, companyId: user.companyId, role: user.role };

    const url = `/api/media/${safeKey}`;
    const accessWhere = projectAccessWhere(sessionUser);
    const signatureWhere = hasCompanyWideAccess(sessionUser.role)
      ? { companyId: sessionUser.companyId, signatureKey: safeKey }
      : { companyId: sessionUser.companyId, id: sessionUser.id, signatureKey: safeKey };

    const [attachment, changeAttachment, document, documentThumb, coverProject, memberPhoto, memberSignature, company, supervisionPhoto] =
      await Promise.all([
        prisma.attachment.findFirst({
          where: { url, registro: { partida: { project: accessWhere } } },
          select: { id: true },
        }),
        prisma.changeAttachment.findFirst({
          where: { url, changeRequest: { project: accessWhere } },
          select: { id: true },
        }),
        prisma.document.findFirst({
          where: { url, project: accessWhere },
          select: { id: true },
        }),
        prisma.document.findFirst({
          where: { thumbKey: safeKey, project: accessWhere },
          select: { id: true },
        }),
        // Identity images (R1): covers are project-scoped; member photos and the
        // company seal are company-scoped; signatures are restricted to the
        // owner or ADMIN/MANAGER of the company.
        prisma.project.findFirst({ where: { coverImageKey: safeKey, ...accessWhere }, select: { id: true } }),
        prisma.user.findFirst({
          where: { companyId: sessionUser.companyId, photoKey: safeKey },
          select: { id: true },
        }),
        prisma.user.findFirst({
          where: signatureWhere,
          select: { id: true },
        }),
        prisma.company.findFirst({ where: { id: sessionUser.companyId, sealKey: safeKey }, select: { id: true } }),
        // The view photo of a sealed supervision. The PDF sibling stays off this
        // route; the report embeds it itself.
        prisma.supervisionPhoto.findFirst({
          where: { key: safeKey, observation: { supervision: { project: accessWhere } } },
          select: { id: true },
        }),
      ]);
    if (
      !attachment &&
      !changeAttachment &&
      !document &&
      !documentThumb &&
      !coverProject &&
      !memberPhoto &&
      !memberSignature &&
      !company &&
      !supervisionPhoto
    ) {
      return errorResponse("Not found", 404);
    }

    const nodeStream = await storage.get(safeKey);
    const webStream = Readable.toWeb(nodeStream as Readable) as ReadableStream;
    return new Response(webStream, {
      headers: {
        ...BASE_SECURITY_HEADERS,
        "Content-Type": contentType,
        "Content-Disposition": `${spreadsheet(contentType) ? "attachment" : "inline"}; filename="${safeKey}"`,
        // Chrome renders a PDF by wrapping its viewer in a synthetic HTML page;
        // the `sandbox` directive blocks that viewer outright (crbug 413851), so
        // "Ver plano" downloaded or blanked instead of rendering. PDFs get a CSP
        // without sandbox — object-src 'self' + inline styles are what the
        // synthetic viewer page needs; script stays blocked and the MIME
        // allowlist already excludes every markup type (SVG/HTML), so the
        // stored-XSS posture is unchanged. Everything else keeps full lockdown.
        "Content-Security-Policy":
          contentType === "application/pdf"
            ? "default-src 'none'; object-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'"
            : "default-src 'none'; frame-ancestors 'none'; sandbox",
        "Cache-Control": memberSignature ? "private, no-store" : "private, no-cache",
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message === "Unauthorized") return errorResponse("Unauthorized", 401);
    if (error instanceof Error && error.message === "Forbidden") return errorResponse("Forbidden", 403);
    return errorResponse("Not found", 404);
  }
}
