import { sanitizePdfText } from "@/lib/report/text";

// pdfkit is a server external. require() matches the informe PDF route.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const PDFDocument = require("pdfkit") as typeof import("pdfkit");

/**
 * Victor has not decided whether a supervisión PDF carries the company seal.
 * This is the only place that decision lives. The builder draws no seal
 * while it is false.
 */
export const INCLUDE_COMPANY_SEAL = false;

const FONT = "Helvetica";
const FONT_BOLD = "Helvetica-Bold";

export type SupervisionPdfInput = {
  projectName: string;
  title: string;
  authorLine: string;
  summaryHeading: string;
  repliesHeading: string;
  signatureHeading: string;
  noReplies: string;
  missingPhoto: string;
  missingSignature: string;
  columns: { bloque: string; low: string; medium: string; critical: string };
  summary: Array<{ bloque: string; low: number; medium: number; critical: number }>;
  observations: Array<{
    number: number;
    bloque: string;
    priority: string;
    description: string;
    photos: Buffer[];
  }>;
  replies: Array<{ author: string; when: string; text: string }>;
  signaturePng: Buffer | null;
};

function text(value: string): string {
  return sanitizePdfText(value);
}

export function buildSupervisionPdf(input: SupervisionPdfInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "LETTER", margin: 50 });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.font(FONT_BOLD).fontSize(16).text(text(input.title));
    doc.moveDown(0.3);
    doc.font(FONT).fontSize(11).fillColor("#222").text(text(input.projectName));
    doc.text(text(input.authorLine));
    doc.moveDown();

    doc.font(FONT_BOLD).fontSize(12).text(text(input.summaryHeading));
    doc.moveDown(0.4);
    doc.font(FONT_BOLD).fontSize(9);
    doc.text(
      `${text(input.columns.bloque)}    ${text(input.columns.low)}    ${text(input.columns.medium)}    ${text(input.columns.critical)}`,
    );
    doc.font(FONT).fontSize(9);
    for (const row of input.summary) {
      doc.text(`${text(row.bloque)}    ${row.low}    ${row.medium}    ${row.critical}`);
    }
    doc.moveDown();

    for (const observation of input.observations) {
      doc.font(FONT_BOLD).fontSize(11).fillColor("#111").text(
        `${observation.number}. ${text(observation.bloque)} · ${text(observation.priority)}`,
      );
      doc.font(FONT).fontSize(10).text(text(observation.description));
      for (const photo of observation.photos) {
        if (doc.y > 640) doc.addPage();
        try {
          doc.image(photo, { fit: [240, 180] });
        } catch {
          doc.font(FONT).fontSize(9).fillColor("#666").text(text(input.missingPhoto));
        }
        doc.moveDown(0.3);
      }
      doc.moveDown(0.4);
    }

    doc.font(FONT_BOLD).fontSize(12).fillColor("#111").text(text(input.repliesHeading));
    doc.moveDown(0.3);
    if (input.replies.length === 0) {
      doc.font(FONT).fontSize(10).text(text(input.noReplies));
    } else {
      for (const reply of input.replies) {
        doc.font(FONT_BOLD).fontSize(10).text(`${text(reply.author)} · ${text(reply.when)}`);
        doc.font(FONT).fontSize(10).text(text(reply.text));
        doc.moveDown(0.3);
      }
    }

    doc.moveDown();
    doc.font(FONT_BOLD).fontSize(12).text(text(input.signatureHeading));
    if (input.signaturePng) {
      try {
        doc.image(input.signaturePng, { fit: [180, 80] });
      } catch {
        doc.font(FONT).fontSize(9).text(text(input.missingSignature));
      }
    }

    // Company seal: only INCLUDE_COMPANY_SEAL. Victor has not asked for one.
    if (INCLUDE_COMPANY_SEAL) {
      doc.moveDown(0.2);
    }

    doc.end();
  });
}
