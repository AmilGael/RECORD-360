import { prisma } from "@/lib/db";
import { projectAccessWhere } from "@/lib/authz/projects";
import { requireFreshSession } from "@/lib/auth/session";
import { getDict } from "@/i18n/server";
import { roleLabel } from "@/lib/format/role";
import { formatTimestamp } from "@/lib/format/datetime";
import { sanitizeFilename } from "@/lib/report/params";
import { pdfRateLimitResponse } from "@/lib/report/rate-limit";
import { storage } from "@/lib/storage";
import { readObject } from "@/lib/supervision/images";
import { buildSupervisionPdf } from "@/lib/supervision/pdf";
import { APP_TIME_ZONE } from "@/lib/time/zone";

async function bufferOrNull(key: string): Promise<Buffer | null> {
  try {
    return await readObject(key, storage);
  } catch {
    return null;
  }
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const user = await requireFreshSession();
    const limited = await pdfRateLimitResponse(user.id);
    if (limited) return limited;
    const sessionUser = { id: user.id, companyId: user.companyId, role: user.role };
    const supervision = await prisma.supervision.findFirst({
      where: { id, project: projectAccessWhere(sessionUser) },
      include: {
        project: { select: { name: true } },
        observations: { orderBy: { position: "asc" }, include: { photos: { orderBy: { position: "asc" } } } },
        replies: { orderBy: { position: "asc" } },
      },
    });
    if (!supervision) return new Response("Not found", { status: 404 });

    const { lang, t } = await getDict();
    const S = t.supervision;
    const date = new Intl.DateTimeFormat(lang === "es" ? "es-DO" : "en-US", {
      timeZone: APP_TIME_ZONE,
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(supervision.startedAt);
    const ungrouped = t.project.ungrouped;
    const priorityName = (priority: string) =>
      priority === "CRITICAL" ? S.priorityCritical : priority === "MEDIUM" ? S.priorityMedium : S.priorityLow;

    const summary = new Map<string, { low: number; medium: number; critical: number }>();
    for (const observation of supervision.observations) {
      const bloque = observation.segmentName ?? ungrouped;
      const row = summary.get(bloque) ?? { low: 0, medium: 0, critical: 0 };
      if (observation.priority === "LOW") row.low += 1;
      else if (observation.priority === "MEDIUM") row.medium += 1;
      else row.critical += 1;
      summary.set(bloque, row);
    }

    const observations = [];
    for (const observation of supervision.observations) {
      const photos: Buffer[] = [];
      for (const photo of observation.photos) {
        const bytes = await bufferOrNull(photo.pdfKey);
        if (bytes) photos.push(bytes);
      }
      observations.push({
        number: observation.position + 1,
        bloque: observation.segmentName ?? ungrouped,
        priority: priorityName(observation.priority),
        description: observation.description,
        photos,
      });
    }

    const signaturePng = await bufferOrNull(supervision.signatureKey);
    const pdf = await buildSupervisionPdf({
      projectName: supervision.project.name,
      title: S.title.replace("{date}", date),
      authorLine: `${supervision.authorName} · ${roleLabel(supervision.authorRole, lang)}`,
      summaryHeading: S.summary,
      repliesHeading: S.replies,
      signatureHeading: S.signature,
      noReplies: S.noReplies,
      missingPhoto: S.missingPhoto,
      missingSignature: S.missingSignature,
      columns: { bloque: S.area, low: S.priorityLow, medium: S.priorityMedium, critical: S.priorityCritical },
      summary: [...summary.entries()].map(([bloque, counts]) => ({ bloque, ...counts })),
      observations,
      replies: supervision.replies.map((reply) => ({
        author: reply.authorName,
        when: formatTimestamp(reply.serverCreatedAt, lang),
        text: reply.text,
      })),
      signaturePng,
    });
    const filename = `${sanitizeFilename(supervision.project.name)}-${S.fileName}-${date}.pdf`;
    return new Response(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename.replace(/[^\w.\-]+/g, "-")}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "Unauthorized") return new Response(null, { status: 401 });
    if (message === "Forbidden") return new Response(null, { status: 403 });
    console.error("[supervision pdf]", error);
    const { t } = await getDict();
    return new Response(t.serverErrors.generic, { status: 500 });
  }
}
