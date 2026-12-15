// Page rendering for the in-app plan viewer. A phone cannot hold a canvas much
// past these sizes (iOS draws nothing instead of failing), so a large sheet is
// drawn at lower resolution and stretched to its size on screen.

export const MAX_CANVAS_PIXELS = 8_388_608;
export const MAX_CANVAS_SIDE = 4096;
/** A file can declare any page count; past this the tab would hang laying them out. */
export const MAX_PAGES = 500;

export function shownPageCount(numPages: number): number {
  return Math.min(numPages, MAX_PAGES);
}

export type RenderSize = { cssWidth: number; cssHeight: number; scale: number; width: number; height: number };

export function pageRenderSize(page: { width: number; height: number }, cssWidth: number, pixelRatio: number): RenderSize {
  const cssScale = cssWidth / page.width;
  const scale = Math.min(
    cssScale * pixelRatio,
    Math.sqrt(MAX_CANVAS_PIXELS / (page.width * page.height)),
    MAX_CANVAS_SIDE / Math.max(page.width, page.height),
  );
  return {
    cssWidth,
    cssHeight: page.height * cssScale,
    scale,
    width: Math.max(1, Math.floor(page.width * scale)),
    height: Math.max(1, Math.floor(page.height * scale)),
  };
}

type Viewport = { width: number; height: number };
type Task = { promise: Promise<unknown>; cancel: () => void };
export type RenderPage = {
  getViewport: (options: { scale: number }) => Viewport;
  render: (options: never) => unknown;
  cleanup: () => unknown;
};

/**
 * Draws one page into a new canvas. The returned stop function cancels the
 * task, empties the canvas and releases the page; after it, neither callback
 * runs.
 */
export function startPageRender<C extends HTMLCanvasElement>({
  pdf, number, cssWidth, pixelRatio, createCanvas, onDone, onError,
}: {
  pdf: { getPage: (number: number) => Promise<unknown> };
  number: number;
  cssWidth: number;
  pixelRatio: number;
  createCanvas: () => C;
  onDone: (canvas: C, size: RenderSize) => void;
  onError: () => void;
}): () => void {
  let stopped = false;
  let settled = false;
  let released = false;
  let page: RenderPage | null = null;
  let task: Task | null = null;
  let canvas: C | null = null;

  const release = () => {
    if (released) return;
    released = true;
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
      canvas.remove();
      canvas = null;
    }
    page?.cleanup();
    page = null;
  };

  const run = async () => {
    page = (await pdf.getPage(number)) as RenderPage;
    if (stopped) return;
    const size = pageRenderSize(page.getViewport({ scale: 1 }), cssWidth, pixelRatio);
    const viewport = page.getViewport({ scale: size.scale });
    canvas = createCanvas();
    canvas.width = size.width;
    canvas.height = size.height;
    canvas.style.width = `${size.cssWidth}px`;
    canvas.style.height = `${size.cssHeight}px`;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas");
    task = page.render({ canvasContext: context, viewport, canvas } as never) as Task;
    await task.promise;
    if (!stopped) onDone(canvas, size);
  };

  run()
    .catch(() => {
      if (!stopped) onError();
    })
    .finally(() => {
      settled = true;
      // A cancelled task releases the page only once it has settled.
      if (stopped) release();
    });

  return () => {
    stopped = true;
    task?.cancel();
    // Only release synchronously if the render already settled; an in-flight
    // render releases in `.finally()` once cancellation settles.
    if (settled) release();
  };
}
