/** Phone resize before a photo is stored in IndexedDB. */
export const VIEW_EDGE = 1600;
export const VIEW_QUALITY = 0.72;
export const PDF_EDGE = 320;
export const PDF_QUALITY = 0.5;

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

export async function downscalePhoto(file: Blob): Promise<{ view: Blob; pdf: Blob }> {
  const bitmap = await createImageBitmap(file);
  try {
    const viewBox = scaled(bitmap.width, bitmap.height, VIEW_EDGE);
    let pdfBox = scaled(bitmap.width, bitmap.height, PDF_EDGE);
    const viewRatio = viewBox.width / viewBox.height;
    const pdfRatio = pdfBox.width / pdfBox.height;
    if (Math.abs(viewRatio - pdfRatio) / viewRatio > 0.02) {
      pdfBox = { ...pdfBox, height: Math.max(1, Math.round(pdfBox.width / viewRatio)) };
    }
    const view = await canvasJpeg(bitmap, viewBox.width, viewBox.height, VIEW_QUALITY);
    const pdf = await canvasJpeg(bitmap, pdfBox.width, pdfBox.height, PDF_QUALITY);
    return { view, pdf };
  } finally {
    bitmap.close();
  }
}
