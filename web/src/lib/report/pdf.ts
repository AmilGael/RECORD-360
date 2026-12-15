// Shared pdfkit report builder (R2). pdfkit is in serverExternalPackages, so
// require() at runtime like the existing partida report route does.
import QRCode from "qrcode";
import type { ReportData } from "./data";
import type { Lang } from "@/i18n/dictionaries";
import { formatPeriodDate } from "@/lib/format/period";
import { formatCalendarDay, formatDate } from "@/lib/format/datetime";
import { pdfAttachmentCount, pdfCategory, pdfChangeState, pdfLabels, pdfTime, sanitizePdfText } from "./text";
import { resolveAppUrl } from "@/lib/app-url";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const PDFDocument = require("pdfkit") as typeof import("pdfkit");

const FONT_BOLD = "Helvetica-Bold";
const FONT_NORMAL = "Helvetica";
const FONT_SMALL = "Helvetica-Oblique";
const PRIMARY = "#111111";
const MUTED = "#555555";
const RULE = "#cccccc";

// R3 WS11: fixed bottom-right footer stamp for the company seal (visual brand
// image, Company.sealKey — NOT the cryptographic record seal/"Sello" string
// stamped per-signature elsewhere). Sized/positioned to stay clear of the QR
// (top-right), the page-number line (bottom-center, y = height-40), and the
// informe firma block (bottom-LEFT, in-flow at x ~ 50).
const SEAL_SIZE = 70;
const SEAL_MARGIN_RIGHT = 50;
const SEAL_BOTTOM_OFFSET = 130; // top edge this far above the page bottom

// Reserved footer band (review IMPORTANT 1): the seal occupies
// y ∈ [height-130, height-60] inside the default text column, and flowing
// body text would otherwise reach down to the old 50px bottom margin and
// paint OVER a seal stamped earlier on the same page. Reserving the band via
// an asymmetric BOTTOM margin makes pdfkit page-break body text above it —
// the seal and the page-number line (explicit-y writes ignore margins) then
// live alone in the band. Used as `margins.bottom` by BOTH pdf builders
// (this file and the partida report route).
export const PAGE_BOTTOM_RESERVED = 140;
// The informe footer block (rule + "Solicitado por" + firma image) needs
// ~100px of writable space to stay together on one page; the addPage guard
// below fires when less than that remains above the reserved band.
const INFORME_FOOTER_BLOCK = 100;

function collect(doc: InstanceType<typeof PDFDocument>): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
}

function rule(doc: InstanceType<typeof PDFDocument>, color = RULE, width = 0.5) {
  doc.moveTo(50, doc.y).lineTo(doc.page.width - 50, doc.y).strokeColor(color).lineWidth(width).stroke();
}

/**
 * Stamp the company seal image at a fixed bottom-right position on EVERY page
 * of the document (R3 WS11 — "seal on every page of every export"). A no-op
 * when there is no seal (missing-seal policy: the export still proceeds; the
 * caller/route surfaces that separately, e.g. a response header).
 *
 * `autoFirstPage` creates page 0 before any caller code runs, so the first
 * page can't be caught by a "pageAdded" listener registered after the fact —
 * it is stamped once explicitly here, then the listener covers every
 * subsequent page. The image is opened once via `doc.openImage(sealPng)` so
 * pdfkit embeds a single shared image XObject and references it on every page
 * (O(1) image objects regardless of page count).
 */
export function stampSealOnEveryPage(doc: InstanceType<typeof PDFDocument>, sealPng: Buffer | null): void {
  if (!sealPng) return;
  let opened: unknown;
  try {
    opened = (doc as unknown as { openImage(src: Buffer): unknown }).openImage(sealPng);
  } catch (err) {
    console.error("[report/pdf] skipping invalid seal image", err);
    return;
  }
  const draw = () => {
    try {
      const x = doc.page.width - SEAL_MARGIN_RIGHT - SEAL_SIZE;
      const y = doc.page.height - SEAL_BOTTOM_OFFSET;
      doc.image(opened as string, x, y, { fit: [SEAL_SIZE, SEAL_SIZE] });
    } catch (err) {
      console.error("[report/pdf] failed to draw seal image", err);
    }
  };
  draw();
  doc.on("pageAdded", draw);
}

export type InformeRender = {
  contentMd: string;
  requesterName: string;
  firmaPng: Buffer | null;
  /** WS7: audience archetype name shown under the header, already in the reader's language. */
  archetypeLabel?: string | null;
};

function coverageLine(data: ReportData, lang: Lang, isInforme: boolean): string {
  const L = pdfLabels(lang);
  const { type, name } = data.scope;
  if (isInforme) return type === "partida" ? L.informePartida : type === "segment" ? L.informeBlock : L.informeSite;
  if (type === "project") return L.wholeSite;
  return `${type === "segment" ? L.block : L.partida}: ${sanitizePdfText(name ?? "")}`;
}

export async function buildReportPdf(opts: {
  data: ReportData;
  /** The requesting user's language; every label and date follows it. */
  lang: Lang;
  generatedBy: string;
  informe?: InformeRender;
  /** WS11: company seal (Company.sealKey), stamped on every page. null/undefined = no seal on file. */
  sealPng?: Buffer | null;
}): Promise<Buffer> {
  const { data, lang, generatedBy, informe, sealPng = null } = opts;
  const L = pdfLabels(lang);
  // bufferPages: true — WITHOUT it, pdfkit flushes each page to the output
  // stream as soon as the next page starts, and the page-number loop below
  // (which switchToPage()s back to every page after the whole document is
  // written) throws "out of bounds" on any report spanning more pages than
  // pdfkit's internal window. Pre-existing latent bug (Phase A finding) —
  // it never surfaced because no prior test produced a multi-page report.
  // Asymmetric bottom margin: reserves the seal/page-number band so flowing
  // body text page-breaks above it instead of painting over the seal (see
  // PAGE_BOTTOM_RESERVED).
  const doc = new PDFDocument({
    margins: { top: 50, left: 50, right: 50, bottom: PAGE_BOTTOM_RESERVED },
    size: "A4",
    autoFirstPage: true,
    bufferPages: true,
  });
  const done = collect(doc);

  stampSealOnEveryPage(doc, sealPng);

  // ── Header: company, obra, scope, range, code + QR ─────────────────────────
  const qr = await QRCode.toBuffer(
    `${resolveAppUrl()}/verify/${data.project.registrationCode}`,
    { margin: 1, width: 110 },
  );
  try {
    doc.image(qr, doc.page.width - 50 - 80, 50, { width: 80 });
  } catch (err) {
    console.error("[report/pdf] failed to draw QR image", err);
  }

  doc.font(FONT_BOLD).fontSize(18).fillColor(PRIMARY).text(sanitizePdfText(data.project.companyName), 50, 50, { width: doc.page.width - 200 });
  doc.font(FONT_NORMAL).fontSize(11).fillColor(MUTED);
  doc.text(`${L.site}: ${sanitizePdfText(data.project.name)}`);
  doc.text(coverageLine(data, lang, Boolean(informe)));
  doc.font(FONT_NORMAL).fontSize(10);
  doc.text(`${L.registrationCode}: ${data.project.registrationCode}`);
  if (data.from || data.to) {
    const day = (d: Date) => sanitizePdfText(formatCalendarDay(formatPeriodDate(d), lang));
    doc.text(`${L.period}: ${data.from ? day(data.from) : L.periodStart} - ${data.to ? day(data.to) : L.periodToday}`);
  }
  doc.text(`${L.generated}: ${pdfTime(new Date(), lang)}  ·  ${L.by} ${sanitizePdfText(generatedBy)}`);
  doc.text(L.timeZone);
  if (informe?.archetypeLabel) {
    doc.text(`${L.audience}: ${sanitizePdfText(informe.archetypeLabel)}`);
  }
  doc.moveDown(0.6);
  rule(doc, "#333333", 1.5);
  doc.moveDown(0.8);

  if (informe) {
    // ── Informe body: minimal markdown (#, ##, -, plain) ──────────────────────
    for (const raw of informe.contentMd.split("\n")) {
      const line = sanitizePdfText(raw.trimEnd());
      if (!line.trim()) { doc.moveDown(0.4); continue; }
      if (line.startsWith("## ")) {
        doc.moveDown(0.3); doc.font(FONT_BOLD).fontSize(12).fillColor(PRIMARY).text(line.slice(3));
      } else if (line.startsWith("# ")) {
        doc.moveDown(0.4); doc.font(FONT_BOLD).fontSize(14).fillColor(PRIMARY).text(line.slice(2));
      } else if (/^[-–—•] /.test(line)) {
        doc.font(FONT_NORMAL).fontSize(10).fillColor(PRIMARY).text(`  •  ${line.slice(2)}`, { lineGap: 1 });
      } else {
        doc.font(FONT_NORMAL).fontSize(10).fillColor(PRIMARY).text(line, { lineGap: 1 });
      }
    }
    // ── Footer block: requester + firma (bottom-left, in-flow). The company
    // seal is NOT repeated here — it is already stamped fixed bottom-right on
    // every page (stampSealOnEveryPage above), so it isn't duplicated on the
    // last page. The guard keeps the whole block on one page: writable space
    // now ends at height - PAGE_BOTTOM_RESERVED (reserved seal band).
    if (doc.y > doc.page.height - (PAGE_BOTTOM_RESERVED + INFORME_FOOTER_BLOCK)) doc.addPage();
    doc.moveDown(1.2);
    rule(doc);
    doc.moveDown(0.6);
    doc.font(FONT_BOLD).fontSize(10).fillColor(PRIMARY).text(`${L.requestedBy}: ${sanitizePdfText(informe.requesterName)}`);
    if (informe.firmaPng) {
      doc.moveDown(0.3);
      try {
        doc.image(informe.firmaPng, { fit: [160, 60] });
      } catch (err) {
        console.error("[report/pdf] skipping invalid firma image", err);
      }
    }
  } else {
    // ── Deterministic body: partidas summary, registros, cambios ─────────────
    doc.font(FONT_BOLD).fontSize(12).fillColor(PRIMARY).text(L.partidas);
    doc.moveDown(0.2);
    for (const p of data.partidas) {
      doc.font(FONT_NORMAL).fontSize(10).fillColor(PRIMARY)
        .text(`${sanitizePdfText(p.name)}${p.segmentName ? `  (${sanitizePdfText(p.segmentName)})` : ""}  ·  ${p.progressPct}%`);
    }
    doc.moveDown(0.6);
    doc.font(FONT_BOLD).fontSize(12).fillColor(PRIMARY).text(`${L.entries} (${data.registros.length})`);
    doc.moveDown(0.3);
    for (const r of data.registros) {
      doc.font(FONT_BOLD).fontSize(10).fillColor(PRIMARY).text(`${pdfTime(r.serverCreatedAt, lang)}  ·  ${sanitizePdfText(r.authorName)}  ·  ${sanitizePdfText(r.partidaName)}`);
      const meta: string[] = [];
      if (r.category) meta.push(pdfCategory(r.category, lang));
      if (r.locationLabel) meta.push(`${L.location}: ${sanitizePdfText(r.locationLabel)}`);
      if (r.gpsLat !== null && r.gpsLng !== null) meta.push(`GPS: ${r.gpsLat.toFixed(6)}, ${r.gpsLng.toFixed(6)}`);
      if (meta.length) doc.font(FONT_SMALL).fontSize(9).fillColor(MUTED).text(meta.join("  ·  "));
      if (r.text) doc.font(FONT_NORMAL).fontSize(10).fillColor(PRIMARY).text(sanitizePdfText(r.text), { lineGap: 1 });
      doc.font(FONT_SMALL).fontSize(8).fillColor(MUTED)
        .text(`HASH ${r.hash}${r.attachmentCount ? `  ·  ${pdfAttachmentCount(r.attachmentCount, lang)}` : ""}`);
      doc.moveDown(0.4); rule(doc); doc.moveDown(0.5);
    }
    if (data.cambios.length) {
      doc.moveDown(0.4);
      doc.font(FONT_BOLD).fontSize(12).fillColor(PRIMARY).text(L.changes);
      doc.moveDown(0.3);
      for (const c of data.cambios) {
        doc.font(FONT_NORMAL).fontSize(10).fillColor(PRIMARY)
          .text(`${c.code}  ·  ${sanitizePdfText(c.title)}  ·  ${pdfChangeState(c.status, lang)}  ·  ${sanitizePdfText(formatDate(c.createdAt, lang))}`);
        if (c.resolutionNote) doc.font(FONT_SMALL).fontSize(9).fillColor(MUTED).text(sanitizePdfText(c.resolutionNote));
        doc.moveDown(0.3);
      }
    }
  }

  // ── Page numbers ───────────────────────────────────────────────────────────
  // The number is painted INTO the reserved bottom band (height - 40), which is
  // deliberately below margins.bottom = PAGE_BOTTOM_RESERVED. pdfkit's text()
  // auto-paginates whenever a write would cross maxY() = height - margins.bottom
  // (A4: 841.89 - 140 = 701.89), so writing at 801.89 appended a brand-new page
  // on EVERY iteration: a 2-page report shipped as 4, the two real pages left
  // unnumbered, and two otherwise-blank pages carrying "Page 1 / 2" and
  // "Page 2 / 2" — plus a seal each, via the pageAdded hook.
  //
  // Dropping the bottom margin for the duration of the write keeps the number on
  // the page it belongs to. lineBreak:false stops a long label from wrapping
  // into a second line that would overflow again.
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const reserved = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font(FONT_SMALL).fontSize(8).fillColor(MUTED)
      .text(`${L.page} ${i + 1 - range.start} / ${range.count}`, 50, doc.page.height - 40, {
        align: "center",
        width: doc.page.width - 100,
        lineBreak: false,
      });
    doc.page.margins.bottom = reserved;
  }

  doc.end();
  return done;
}
