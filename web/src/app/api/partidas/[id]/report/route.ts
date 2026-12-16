// Server-only route: generates a PDF audit report (legal "black box") for a partida.
// Requires an authenticated session with access to the partida's project.
// Uses pdfkit (serverExternalPackages in next.config.ts) so AFM fonts load from disk.
import { prisma } from "@/lib/db";
import { projectAccessWhere } from "@/lib/authz/projects";
import { verifyChain } from "@/lib/registro/hash";
import { toStored } from "@/lib/registro/map";
import { requireFreshSession } from "@/lib/auth/session";
import { pdfRateLimitResponse } from "@/lib/report/rate-limit";
import { getDict } from "@/i18n/server";
import { missingSealResponse, parseRangeParam, sanitizeFilename } from "@/lib/report/params";
import { loadCompanySealPng } from "@/lib/report/seal";
import { stampSealOnEveryPage, PAGE_BOTTOM_RESERVED } from "@/lib/report/pdf";
import { pdfAttachmentCount, pdfCategory, pdfLabels, pdfRole, pdfTime, sanitizePdfText } from "@/lib/report/text";
import { zonedDate } from "@/lib/time/zone";
import { resolveAppUrl } from "@/lib/app-url";
import QRCode from "qrcode";
// pdfkit is listed in serverExternalPackages and must be required at runtime.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const PDFDocument = require("pdfkit") as typeof import("pdfkit");

/** Collect pdfkit's output stream into a single Buffer. */
function collectPdfBuffer(doc: InstanceType<typeof PDFDocument>): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;

  // Resolve author names (scoped to the same company for safety)
  try {
    // Auth gate
    const user = await requireFreshSession();
    const limited = await pdfRateLimitResponse(user.id);
    if (limited) return limited;
    const sessionUser = { id: user.id, companyId: user.companyId, role: user.role };

    // Parse optional time-range query params
    const url = new URL(req.url);
    const from = parseRangeParam(url, "from");
    const to = parseRangeParam(url, "to");
    if (from === "invalid" || to === "invalid") {
      const { t } = await getDict();
      return new Response(t.serverErrors.informeDateInvalid, { status: 400 });
    }
    const hasRange = from !== null || to !== null;
    const fromTo = hasRange
      ? { serverCreatedAt: { gte: from ?? undefined, lte: to ?? undefined } }
      : undefined;

    // Load partida scoped to tenant + project access
    const partida = await prisma.partida.findFirst({
      where: {
        id,
        deletedAt: null,
        project: projectAccessWhere(sessionUser),
      },
      include: {
        project: {
          select: {
            id: true,
            name: true,
            registrationCode: true,
            company: { select: { name: true } },
          },
        },
        registros: {
          where: fromTo,
          orderBy: [{ serverCreatedAt: "asc" }, { id: "asc" }],
          include: {
            attachments: true,
            location: true,
          },
        },
        signatures: { orderBy: { signedAt: "asc" } },
      },
    });
    if (!partida) return new Response("Not found", { status: 404 });

    // Resolve author names (scoped to the same company for safety)
    const authorIds = [...new Set(partida.registros.map((r) => r.authorId))];
    const authors = authorIds.length
      ? await prisma.user.findMany({
          where: { id: { in: authorIds }, companyId: user.companyId },
          select: { id: true, name: true },
        })
      : [];
    const authorMap = new Map(authors.map((a) => [a.id, a.name]));

    // Resolve requester name for the "Generado por" header line (scoped to same company)
    const requesterRecord = await prisma.user.findFirst({
      where: { id: user.id, companyId: user.companyId },
      select: { name: true },
    });
    const requesterName = requesterRecord?.name ?? user.id;

    // Every label and date follows the requester's language.
    const { lang, t } = await getDict();
    const L = pdfLabels(lang);

    // Chain integrity check — skip on partial range (would give false negatives)
    const chainStatus = hasRange
      ? L.chainPartial
      : verifyChain(partida.registros.map(toStored)).ok ? L.chainOk : L.chainAltered;

    // Progress is stored on the partida itself
    const progressPct = partida.progressPct ?? 0;
    const generatedAt = pdfTime(new Date(), lang);

    // R3 WS11: company seal on every page, scoped to the caller's own tenant.
    const sealPng = await loadCompanySealPng(user.companyId);
    if (!sealPng) return missingSealResponse(t.informes.noSealNotice);

    // Build PDF. bufferPages: true — without it, pdfkit flushes each page as
    // soon as the next starts and the page-number loop below (which
    // switchToPage()s back to every page) throws "out of bounds" past a
    // couple of pages (pre-existing latent bug, fixed here — see lib/report/pdf.ts).
    // Asymmetric bottom margin: reserves the seal/page-number band so body
    // text page-breaks above it instead of painting over the per-page seal
    // (PAGE_BOTTOM_RESERVED, shared with lib/report/pdf.ts).
    const doc = new PDFDocument({
      margins: { top: 50, left: 50, right: 50, bottom: PAGE_BOTTOM_RESERVED },
      size: "A4",
      autoFirstPage: true,
      bufferPages: true,
    });
    const bufferPromise = collectPdfBuffer(doc);
    stampSealOnEveryPage(doc, sealPng);

  // ── Header ──────────────────────────────────────────────────────────────────
  const FONT_BOLD = "Helvetica-Bold";
  const FONT_NORMAL = "Helvetica";
  const FONT_SMALL = "Helvetica-Oblique";
  const PRIMARY = "#111111";
  const MUTED = "#555555";
  const RULE_COLOR = "#cccccc";

  // QR code top-right (verify URL)
  const qr = await QRCode.toBuffer(
    `${resolveAppUrl()}/verify/${partida.project.registrationCode}`,
    { margin: 1, width: 110 },
  );
  try {
    doc.image(qr, doc.page.width - 50 - 80, 50, { width: 80 });
  } catch (err) {
    console.error("[partida report] failed to draw QR image", err);
  }

  doc.font(FONT_BOLD).fontSize(18).fillColor(PRIMARY).text(sanitizePdfText(partida.project.company.name), 50, 50, { width: doc.page.width - 200 });
  doc.font(FONT_NORMAL).fontSize(11).fillColor(MUTED);
  doc.text(`${L.site}: ${sanitizePdfText(partida.project.name)}`);
  doc.text(`${L.partida}: ${sanitizePdfText(partida.name)}`);
  doc.font(FONT_NORMAL).fontSize(10);
  doc.text(`${L.registrationCode}: ${partida.project.registrationCode}`);
  doc.moveDown(0.3);
  doc.font(FONT_NORMAL).fontSize(10).fillColor(MUTED);
  doc.text(`${L.progress}: ${progressPct}%`);
  doc.text(`${L.generated}: ${generatedAt}  ·  ${L.by} ${sanitizePdfText(requesterName)}`);
  doc.text(L.timeZone);
  doc.text(`${L.integrity}: ${chainStatus}`);
  doc.text(`${L.entries}: ${partida.registros.length}`);
  doc.moveDown(0.5);

  // Thick separator under header
  doc
    .moveTo(50, doc.y)
    .lineTo(doc.page.width - 50, doc.y)
    .strokeColor("#333333")
    .lineWidth(1.5)
    .stroke();
  doc.moveDown(0.8);

  // ── Per-registro blocks ───────────────────────────────────────────────────
  for (const r of partida.registros) {
    const date = pdfTime(r.serverCreatedAt, lang);
    const authorName = sanitizePdfText(authorMap.get(r.authorId) ?? r.authorId);

    // fecha · autor
    doc.font(FONT_BOLD).fontSize(10).fillColor(PRIMARY);
    doc.text(`${date}  ·  ${authorName}`);

    // category / location / GPS line (omit empties)
    const metaParts: string[] = [];
    if (r.category) metaParts.push(pdfCategory(r.category, lang));
    if (r.location?.label) metaParts.push(`${L.location}: ${sanitizePdfText(r.location.label)}`);
    if (r.gpsLat !== null && r.gpsLng !== null) {
      metaParts.push(`GPS: ${Number(r.gpsLat).toFixed(6)}, ${Number(r.gpsLng).toFixed(6)}`);
    }
    if (metaParts.length) {
      doc.font(FONT_SMALL).fontSize(9).fillColor(MUTED);
      doc.text(metaParts.join("  ·  "));
    }

    // text body
    if (r.text) {
      doc.font(FONT_NORMAL).fontSize(10).fillColor(PRIMARY);
      doc.text(sanitizePdfText(r.text), { lineGap: 1 });
    }

    // hash + attachment count
    doc.font(FONT_SMALL).fontSize(8).fillColor(MUTED);
    const attLine = r.attachments.length > 0 ? `  ·  ${pdfAttachmentCount(r.attachments.length, lang)}` : "";
    doc.text(`HASH ${r.hash}${attLine}`);

    // thin rule separator
    doc.moveDown(0.4);
    doc
      .moveTo(50, doc.y)
      .lineTo(doc.page.width - 50, doc.y)
      .strokeColor(RULE_COLOR)
      .lineWidth(0.5)
      .stroke();
    doc.moveDown(0.5);
  }

  // ── Firmas (sign-offs) ─────────────────────────────────────────────────────
  doc.moveDown(0.4);
  doc.font(FONT_BOLD).fontSize(12).fillColor(PRIMARY).text(L.signatures);
  doc.moveDown(0.3);
  if (partida.signatures.length === 0) {
    doc.font(FONT_SMALL).fontSize(9).fillColor(MUTED).text(L.noSignatures);
  } else {
    for (const s of partida.signatures) {
      const signedAt = pdfTime(s.signedAt, lang);
      doc.font(FONT_BOLD).fontSize(10).fillColor(PRIMARY);
      doc.text(`${signedAt}  ·  ${sanitizePdfText(s.signerName)} (${pdfRole(s.signerRole, lang)})`);
      if (s.statement) {
        doc.font(FONT_NORMAL).fontSize(10).fillColor(PRIMARY);
        doc.text(sanitizePdfText(s.statement), { lineGap: 1 });
      }
      doc.font(FONT_SMALL).fontSize(8).fillColor(MUTED);
      doc.text(`${L.seal} ${s.seal}`);
      doc.text(`${L.logState}: ${s.chainHead || L.emptyLog}`);
      doc.moveDown(0.5);
    }
  }

  // ── Page numbers ─────────────────────────────────────────────────────────
  // The number sits in the reserved bottom band. With the margin left in place,
  // pdfkit's text() paginates and puts it on a new blank page (lib/report/pdf.ts).
  const pageCount = doc.bufferedPageRange().count;
  for (let i = 0; i < pageCount; i++) {
    doc.switchToPage(i);
    const reserved = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc
      .font(FONT_SMALL)
      .fontSize(8)
      .fillColor(MUTED)
      .text(`${L.page} ${i + 1} / ${pageCount}`, 50, doc.page.height - 40, {
        align: "center",
        width: doc.page.width - 100,
        lineBreak: false,
      });
    doc.page.margins.bottom = reserved;
  }

    doc.end();
    const pdfBuffer = await bufferPromise;

    // Filename: <obra>-<partida>-<YYYY-MM-DD>.pdf
    const today = zonedDate(new Date());
    const filename = `${sanitizeFilename(partida.project.name)}-${sanitizeFilename(partida.name)}-${today}.pdf`;

    return new Response(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    const { t } = await getDict();
    if (error instanceof Error && (error.message === "Unauthorized" || error.message === "Forbidden")) {
      return new Response(t.serverErrors.unauthorized, { status: error.message === "Forbidden" ? 403 : 401 });
    }
    console.error("[partida report]", error);
    return new Response(t.serverErrors.generic, { status: 500 });
  }
}
