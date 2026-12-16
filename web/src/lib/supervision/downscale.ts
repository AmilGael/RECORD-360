import { PDF_MAX_BYTES } from "./limits";

/** Phone resize before a photo is stored in IndexedDB. */
export const VIEW_EDGE = 1600;
export const VIEW_QUALITY = 0.72;
export const PDF_EDGE = 320;
export const PDF_QUALITY = 0.5;

/** Tried in order at the current size before the sibling is drawn smaller. */
const PDF_QUALITIES = [PDF_QUALITY, 0.35, 0.22, 0.12];

function scaled(width: number, height: number, edge: number) {
  const longest = Math.max(width, height);
  if (longest <= edge) return { width, height };
  const scale = edge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

async function canvasJpeg(source: ImageBitmap, width: number, height: number, quality: number): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.drawImage(source, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob) throw new Error("jpeg");
  return blob;
}

function pdfBox(width: number, height: number, edge: number, viewRatio: number) {
  const box = scaled(width, height, edge);
  const pdfRatio = box.width / box.height;
  if (Math.abs(viewRatio - pdfRatio) / viewRatio > 0.02) {
    return { ...box, height: Math.max(1, Math.round(box.width / viewRatio)) };
  }
  return box;
}

/**
 * The view stays at 1600 px. The sibling starts at 320 px and quality 0.5,
 * then drops quality, then draws smaller, until it is at most 16 KB.
 */
export async function downscalePhoto(file: Blob): Promise<{ view: Blob; pdf: Blob }> {
  const bitmap = await createImageBitmap(file);
  try {
    const viewBox = scaled(bitmap.width, bitmap.height, VIEW_EDGE);
    const view = await canvasJpeg(bitmap, viewBox.width, viewBox.height, VIEW_QUALITY);
    const viewRatio = viewBox.width / viewBox.height;
    let edge = PDF_EDGE;
    let pdf = await canvasJpeg(bitmap, 1, 1, PDF_QUALITIES[PDF_QUALITIES.length - 1]);
    for (let step = 0; step < 14; step++) {
      const box = pdfBox(bitmap.width, bitmap.height, edge, viewRatio);
      let fitted: Blob | null = null;
      for (const quality of PDF_QUALITIES) {
        const candidate = await canvasJpeg(bitmap, box.width, box.height, quality);
        if (candidate.size <= PDF_MAX_BYTES) {
          fitted = candidate;
          break;
        }
      }
      if (fitted) {
        pdf = fitted;
        break;
      }
      const next = Math.max(1, Math.round(edge * 0.75));
      if (next === edge) break;
      edge = next;
    }
    return { view, pdf };
  } finally {
    bitmap.close();
  }
}
