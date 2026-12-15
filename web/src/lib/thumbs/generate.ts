/**
 * Browser-only. Loaded with a dynamic import so Node tests and the server
 * never pull pdfjs-dist. A failed miniature must never block the upload.
 */
// Type-only: erased at build, so it never loads pdfjs-dist on the server.
import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";

const MAX_BYTES = 30 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const LONG_SIDE = 480;

/** Lets the timeout stop work that is still running, not just stop waiting for it. */
type Job = { cancel: () => void };

export async function generateThumbnail(file: File): Promise<Blob | null> {
  if (file.size > MAX_BYTES) return null;
  const job: Job = { cancel: () => {} };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      job.cancel();
      resolve(null);
    }, TIMEOUT_MS);
  });
  try {
    return await Promise.race([run(file, job).catch(() => null), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function run(file: File, job: Job): Promise<Blob | null> {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  if (isPdf) return pdfThumb(file, job);
  if (file.type.startsWith("image/")) return imageThumb(file);
  return null;
}

async function imageThumb(file: File): Promise<Blob | null> {
  const bmp = await createImageBitmap(file);
  try {
    const longest = Math.max(bmp.width, bmp.height) || 1;
    const scale = longest > LONG_SIDE ? LONG_SIDE / longest : 1;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return canvasToThumb(canvas);
  } finally {
    bmp.close();
  }
}

async function pdfThumb(file: File, job: Job): Promise<Blob | null> {
  // Legacy build + worker from our origin. v5+ needs Node 22; 4.10.38 is the
  // pin. Import inside the function so a server/test graph never loads it.
  // Do not add pdfjs-dist to transpilePackages: SWC injects @swc/helpers
  // specifiers the fake-worker path cannot resolve.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
  const data = new Uint8Array(await file.arrayBuffer());
  // Production CSP forbids eval; pdf.js will try it unless this is false.
  const task = pdfjs.getDocument({ data, isEvalSupported: false });
  // Destroying the task frees the parsed document and its worker. Without it
  // every call leaves a live worker behind, and a backfill over many plans
  // runs the phone out of memory. A timeout destroys it too, which also stops
  // a render still in progress.
  job.cancel = () => { void task.destroy(); };
  try {
    return await renderFirstPage(await task.promise);
  } finally {
    void task.destroy();
  }
}

/** Attachment types for which `generateThumbnail` can produce a miniature. */
export function isThumbnailableFileType(fileType: string): boolean {
  return fileType === "IMAGE" || fileType === "PDF";
}

/**
 * Scale factor for rendering a PDF page into a thumbnail canvas so that
 * neither width nor height exceeds `maxSide`. Prevents tall, narrow PDF pages
 * from producing enormous canvases that crash mobile browsers.
 */
export function thumbScaleForViewport(width: number, height: number, maxSide = LONG_SIDE): number {
  const longest = Math.max(width, height);
  if (!Number.isFinite(longest) || longest <= 0) return 1;
  return maxSide / longest;
}

async function renderFirstPage(pdf: PDFDocumentProxy): Promise<Blob | null> {
  const page = await pdf.getPage(1);
  const base = page.getViewport({ scale: 1 });
  const scale = thumbScaleForViewport(base.width, base.height, LONG_SIDE);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.min(LONG_SIDE, Math.max(1, Math.round(viewport.width)));
  canvas.height = Math.min(LONG_SIDE, Math.max(1, Math.round(viewport.height)));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  // pdfjs 4.10.38 throws "Canvas is not specified" unless the element is passed;
  // the bundled types for this pin omit that field.
  await page.render({ canvasContext: ctx, viewport, canvas } as Parameters<typeof page.render>[0]).promise;
  return canvasToThumb(canvas);
}

function canvasToThumb(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (blob && blob.type === "image/webp") {
        resolve(blob);
        return;
      }
      // Older iOS reports a different type (or null) for webp.
      canvas.toBlob((jpeg) => resolve(jpeg), "image/jpeg", 0.82);
    }, "image/webp", 0.8);
  });
}
