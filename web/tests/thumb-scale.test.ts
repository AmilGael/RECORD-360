import { describe, expect, it } from "vitest";
import { isThumbnailableFileType, thumbScaleForViewport } from "@/lib/thumbs/generate";

describe("isThumbnailableFileType", () => {
  it("includes IMAGE and PDF and excludes VIDEO and AUDIO", () => {
    expect(isThumbnailableFileType("IMAGE")).toBe(true);
    expect(isThumbnailableFileType("PDF")).toBe(true);
    expect(isThumbnailableFileType("VIDEO")).toBe(false);
    expect(isThumbnailableFileType("AUDIO")).toBe(false);
  });
});

describe("thumbScaleForViewport", () => {
  it("scales landscape pages so width hits LONG_SIDE and height stays within it", () => {
    const scale = thumbScaleForViewport(1684, 1191, 480);
    expect(Math.round(1684 * scale)).toBe(480);
    expect(Math.round(1191 * scale)).toBeLessThanOrEqual(480);
  });

  it("caps very tall, narrow pages so height does not exceed LONG_SIDE", () => {
    const scale = thumbScaleForViewport(10, 10_000, 480);
    expect(Math.round(10_000 * scale)).toBe(480);
    expect(10 * scale).toBeLessThanOrEqual(480);
  });

  it("caps very wide, short pages so width does not exceed LONG_SIDE", () => {
    const scale = thumbScaleForViewport(10_000, 10, 480);
    expect(Math.round(10_000 * scale)).toBe(480);
    expect(10 * scale).toBeLessThanOrEqual(480);
  });

  it("handles portrait pages without exceeding LONG_SIDE on either axis", () => {
    const scale = thumbScaleForViewport(612, 792, 480);
    expect(Math.round(792 * scale)).toBe(480);
    expect(Math.round(612 * scale)).toBeLessThanOrEqual(480);
  });

  it("falls back safely to 1 for zero, negative, or non-finite dimensions", () => {
    expect(thumbScaleForViewport(0, 0, 480)).toBe(1);
    expect(thumbScaleForViewport(-10, -20, 480)).toBe(1);
    expect(thumbScaleForViewport(Number.NaN, 100, 480)).toBe(1);
  });
});
