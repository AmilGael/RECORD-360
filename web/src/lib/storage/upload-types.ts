import type { AttachmentType } from "@prisma/client";

// Allowlist of safe, inline-servable upload types. SVG is intentionally excluded
// (can carry executable script — stored-XSS vector). The stored extension and the
// served Content-Type are both derived from this allowlist — never from the
// user-supplied filename.
export const ALLOWED: Record<string, { ext: string; kind: AttachmentType }> = {
  "image/jpeg": { ext: ".jpg", kind: "IMAGE" },
  "image/png": { ext: ".png", kind: "IMAGE" },
  "image/webp": { ext: ".webp", kind: "IMAGE" },
  "image/gif": { ext: ".gif", kind: "IMAGE" },
  "application/pdf": { ext: ".pdf", kind: "PDF" },
  "video/mp4": { ext: ".mp4", kind: "VIDEO" },
  "video/quicktime": { ext: ".mov", kind: "VIDEO" },
  "audio/mpeg": { ext: ".mp3", kind: "AUDIO" },
  "audio/mp4": { ext: ".m4a", kind: "AUDIO" },
  "audio/webm": { ext: ".weba", kind: "AUDIO" },
};

/** Budget evidence only. Kept out of ALLOWED so a registro cannot upload a spreadsheet. */
export const BUDGET_ALLOWED: Record<string, { ext: string; kind: "SPREADSHEET" }> = {
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": { ext: ".xlsx", kind: "SPREADSHEET" },
  "application/vnd.ms-excel": { ext: ".xls", kind: "SPREADSHEET" },
  "text/csv": { ext: ".csv", kind: "SPREADSHEET" },
};

/** Extension for an allowed upload MIME type, or undefined if not allowed. */
export function extensionForType(contentType: string): string | undefined {
  return ALLOWED[contentType]?.ext ?? BUDGET_ALLOWED[contentType]?.ext;
}

/** AttachmentType (IMAGE/VIDEO/PDF/AUDIO) for an allowed MIME type, or undefined. */
export function attachmentKindForType(contentType: string): AttachmentType | undefined {
  return ALLOWED[contentType]?.kind;
}

/** Spreadsheet MIME for a budget upload, or undefined. Never used by registros. */
export function budgetKindForType(contentType: string): "SPREADSHEET" | undefined {
  return BUDGET_ALLOWED[contentType]?.kind;
}
