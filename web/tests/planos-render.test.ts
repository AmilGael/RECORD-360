import { describe, expect, it, vi } from "vitest";
import { MAX_CANVAS_PIXELS, MAX_CANVAS_SIDE, MAX_PAGES, pageRenderSize, shownPageCount, startPageRender } from "@/lib/planos/render";

describe("pageRenderSize", () => {
  it("draws at the device pixel ratio when the sheet is small", () => {
    expect(pageRenderSize({ width: 400, height: 300 }, 800, 2)).toEqual({
      cssWidth: 800, cssHeight: 600, scale: 4, width: 1600, height: 1200,
    });
  });

  it("caps the canvas of a large sheet at high zoom, keeping its size on screen", () => {
    // A0 landscape at 300% of a 1000px viewer on a 3x phone.
    const size = pageRenderSize({ width: 3370, height: 2384 }, 3000, 3);
    expect(size.cssWidth).toBe(3000);
    expect(size.width * size.height).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
    expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(MAX_CANVAS_SIDE);
  });

  it("caps a very long sheet by its side", () => {
    const size = pageRenderSize({ width: 100, height: 4000 }, 600, 1);
    expect(size.height).toBeLessThanOrEqual(MAX_CANVAS_SIDE);
  });
});

function fakePage() {
  let finish = () => {};
  let fail: (reason: Error) => void = () => {};
  const promise = new Promise<void>((resolve, reject) => { finish = resolve; fail = reject; });
  const task = { promise, cancel: vi.fn(() => fail(new Error("cancelled"))) };
  const page = {
    getViewport: ({ scale }: { scale: number }) => ({ width: 400 * scale, height: 300 * scale }),
    render: vi.fn(() => task),
    cleanup: vi.fn(),
  };
  return { page, task, finish: () => finish() };
}

const canvas = () => ({ width: 0, height: 0, style: {} as Record<string, string>, getContext: () => ({}), remove: vi.fn() });
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("startPageRender", () => {
  it("cancels the running task and releases the page on stop", async () => {
    const { page, task } = fakePage();
    const sheet = canvas();
    const onDone = vi.fn();
    const onError = vi.fn();
    const stop = startPageRender({
      pdf: { getPage: async () => page }, number: 1, cssWidth: 400, pixelRatio: 1,
      createCanvas: () => sheet, onDone, onError,
    });
    await flush();
    stop();
    await flush();
    expect(task.cancel).toHaveBeenCalledTimes(1);
    expect(page.cleanup).toHaveBeenCalled();
    expect(sheet.width).toBe(0);
    expect(sheet.remove).toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it("hands over the finished canvas", async () => {
    const { page, finish } = fakePage();
    const sheet = canvas();
    const onDone = vi.fn();
    startPageRender({
      pdf: { getPage: async () => page }, number: 1, cssWidth: 800, pixelRatio: 1,
      createCanvas: () => sheet, onDone, onError: vi.fn(),
    });
    await flush();
    finish();
    await flush();
    expect(onDone).toHaveBeenCalledWith(sheet, { cssWidth: 800, cssHeight: 600, scale: 2, width: 800, height: 600 });
  });
});

describe("shownPageCount", () => {
  it("shows a long set whole and bounds an absurd page count", () => {
    expect(shownPageCount(35)).toBe(35);
    expect(shownPageCount(MAX_PAGES)).toBe(MAX_PAGES);
    expect(shownPageCount(1_000_000)).toBe(MAX_PAGES);
  });
});
