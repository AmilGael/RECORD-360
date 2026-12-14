import { describe, expect, it } from "vitest";
import {
  clampScale,
  clampTransform,
  computeBoundingRect,
  computeFitTransform,
  computeFocusOrFitTransform,
  computePinchTransform,
  DRAG_THRESHOLD_PX,
  ensureRectVisible,
  hasExceededDragThreshold,
  MAX_FIT_SCALE,
  MAX_ZOOM,
  MIN_FIT_SCALE,
  MIN_ZOOM,
  zoomAroundPoint,
  type Rect,
  type StageBounds,
  type ViewportSize,
  type ViewportTransform,
} from "@/lib/activity/diagram-viewport";

describe("clampScale", () => {
  it("clamps zoom scale to [MIN_ZOOM, MAX_ZOOM] by default", () => {
    expect(clampScale(0.1)).toBe(MIN_ZOOM);
    expect(clampScale(0.4)).toBe(0.4);
    expect(clampScale(1)).toBe(1);
    expect(clampScale(1.5)).toBe(1.5);
    expect(clampScale(3)).toBe(MAX_ZOOM);
  });

  it("supports custom bounds and guards non-finite values", () => {
    expect(clampScale(0.5, MIN_FIT_SCALE, MAX_FIT_SCALE)).toBe(MIN_FIT_SCALE);
    expect(clampScale(1.3, MIN_FIT_SCALE, MAX_FIT_SCALE)).toBe(MAX_FIT_SCALE);
    expect(clampScale(Number.NaN, 0.4, 1.5)).toBe(1);
    expect(clampScale(Number.POSITIVE_INFINITY, 0.4, 1.5)).toBe(1);
  });
});

describe("computeBoundingRect", () => {
  it("returns null for an empty list", () => {
    expect(computeBoundingRect([])).toBeNull();
  });

  it("returns the tight union bounding box of multiple rects", () => {
    const rects: Rect[] = [
      { x: 100, y: 20, width: 196, height: 88 },
      { x: 20, y: 164, width: 196, height: 88 },
      { x: 436, y: 164, width: 196, height: 88 },
    ];
    expect(computeBoundingRect(rects)).toEqual({
      x: 20,
      y: 20,
      width: 612,
      height: 232,
    });
  });
});

describe("computeFitTransform", () => {
  const viewport: ViewportSize = { width: 1302, height: 540 };

  it("scales down a wide diagram to fit and centres it in the viewport", () => {
    const stage: Rect = { x: 0, y: 0, width: 1860, height: 390 };
    const t = computeFitTransform(stage, viewport, {
      padding: 24,
      minScale: MIN_FIT_SCALE,
      maxScale: MAX_FIT_SCALE,
    });

    const expectedScale = (1302 - 48) / 1860;
    expect(t.scale).toBeCloseTo(expectedScale, 5);
    expect(t.scale).toBeGreaterThanOrEqual(MIN_FIT_SCALE);
    expect(t.scale).toBeLessThanOrEqual(MAX_FIT_SCALE);

    // Horizontally centered: left margin == right margin == 24px
    expect(t.x).toBeCloseTo(24, 4);
    expect(t.x + stage.width * t.scale).toBeCloseTo(viewport.width - 24, 4);

    // Vertically centered
    const expectedY = (viewport.height - stage.height * t.scale) / 2;
    expect(t.y).toBeCloseTo(expectedY, 4);
  });

  it("never scales above maxScale (1) for small diagrams, centering them cleanly", () => {
    const small: Rect = { x: 0, y: 0, width: 400, height: 220 };
    const t = computeFitTransform(small, viewport, {
      padding: 24,
      minScale: MIN_FIT_SCALE,
      maxScale: MAX_FIT_SCALE,
    });

    expect(t.scale).toBe(1);
    expect(t.x).toBeCloseTo((1302 - 400) / 2, 4);
    expect(t.y).toBeCloseTo((540 - 220) / 2, 4);
  });

  it("respects minScale floor (0.6) when target is extremely wide", () => {
    const huge: Rect = { x: 0, y: 0, width: 3200, height: 390 };
    const t = computeFitTransform(huge, viewport, {
      padding: 24,
      minScale: MIN_FIT_SCALE,
      maxScale: MAX_FIT_SCALE,
    });

    expect(t.scale).toBe(MIN_FIT_SCALE);
    // Center of target maps to center of viewport
    const centerInViewport = (huge.x + huge.width / 2) * t.scale + t.x;
    expect(centerInViewport).toBeCloseTo(viewport.width / 2, 4);
  });

  it("allows fitting all the way down to MIN_ZOOM (0.4) when requested (Ajustar)", () => {
    const huge: Rect = { x: 0, y: 0, width: 2600, height: 390 };
    const t = computeFitTransform(huge, viewport, {
      padding: 24,
      minScale: MIN_ZOOM,
      maxScale: MAX_FIT_SCALE,
    });

    expect(t.scale).toBeCloseTo((1302 - 48) / 2600, 5);
    expect(t.x).toBeCloseTo(24, 4);
    expect(t.x + huge.width * t.scale).toBeCloseTo(viewport.width - 24, 4);
  });

  it("handles non-zero target offsets when centering a selected subtree", () => {
    const subtree: Rect = { x: 1200, y: 150, width: 420, height: 230 };
    const t = computeFitTransform(subtree, viewport, {
      padding: 24,
      minScale: MIN_FIT_SCALE,
      maxScale: MAX_FIT_SCALE,
    });

    expect(t.scale).toBe(1);
    const centerX = (subtree.x + subtree.width / 2) * t.scale + t.x;
    const centerY = (subtree.y + subtree.height / 2) * t.scale + t.y;
    expect(centerX).toBeCloseTo(viewport.width / 2, 4);
    expect(centerY).toBeCloseTo(viewport.height / 2, 4);
  });
});

describe("computeFocusOrFitTransform", () => {
  const viewport: ViewportSize = { width: 1302, height: 540 };

  it("fits the entire diagram when it fits at >= MIN_FIT_SCALE", () => {
    const fullRect: Rect = { x: 0, y: 0, width: 1860, height: 390 };
    const focusRect: Rect = { x: 0, y: 0, width: 900, height: 390 };

    const t = computeFocusOrFitTransform(fullRect, focusRect, viewport, {
      padding: 24,
      minScale: MIN_FIT_SCALE,
      maxScale: MAX_FIT_SCALE,
    });

    expect(t.scale).toBeCloseTo((1302 - 48) / 1860, 5);
    expect(t.x).toBeCloseTo(24, 4);
    expect(t.x + fullRect.width * t.scale).toBeCloseTo(viewport.width - 24, 4);
  });

  it("falls back to framing the focus region when the full tree overflows at MIN_FIT_SCALE", () => {
    // 2600px wide tree would need scale 0.48 (< 0.6), which would clip the left branch if centered on fullRect.
    const fullRect: Rect = { x: 0, y: 0, width: 2600, height: 390 };
    // Root (~1200) + leftmost expanded obra and its children (0..600) -> focusRect is 0..1400
    const focusRect: Rect = { x: 0, y: 0, width: 1400, height: 390 };

    const t = computeFocusOrFitTransform(fullRect, focusRect, viewport, {
      padding: 24,
      minScale: MIN_FIT_SCALE,
      maxScale: MAX_FIT_SCALE,
    });

    // Both left edge (children of expanded obra) and right edge (root) of focusRect stay inside viewport!
    const focusLeft = focusRect.x * t.scale + t.x;
    const focusRight = (focusRect.x + focusRect.width) * t.scale + t.x;
    expect(t.scale).toBeGreaterThanOrEqual(MIN_FIT_SCALE);
    expect(focusLeft).toBeGreaterThanOrEqual(23.5);
    expect(focusRight).toBeLessThanOrEqual(viewport.width - 23.5);
  });

  it("falls back to the expanded branch when root + expanded obra still overflows at MIN_FIT_SCALE (desktop 20-obra tree)", () => {
    const desktopViewport: ViewportSize = { width: 974, height: 420 };
    const fullRect: Rect = { x: 0, y: 0, width: 4167, height: 420 };
    const rootAndExpandedRect: Rect = { x: 18, y: 20, width: 2220, height: 380 };
    const expandedBranchRect: Rect = { x: 18, y: 166, width: 394, height: 234 };
    const primaryNodeRect: Rect = { x: 127, y: 166, width: 192, height: 88 };

    const t = computeFocusOrFitTransform(
      fullRect,
      [rootAndExpandedRect, expandedBranchRect, primaryNodeRect],
      desktopViewport,
      { padding: 24, minScale: MIN_FIT_SCALE, maxScale: MAX_FIT_SCALE },
    );

    const branchLeft = expandedBranchRect.x * t.scale + t.x;
    const branchRight = (expandedBranchRect.x + expandedBranchRect.width) * t.scale + t.x;
    const nodeLeft = primaryNodeRect.x * t.scale + t.x;
    const nodeRight = (primaryNodeRect.x + primaryNodeRect.width) * t.scale + t.x;

    expect(t.scale).toBeGreaterThanOrEqual(MIN_FIT_SCALE);
    expect(branchLeft).toBeGreaterThanOrEqual(23.5);
    expect(branchRight).toBeLessThanOrEqual(desktopViewport.width - 23.5);
    expect(nodeLeft).toBeGreaterThanOrEqual(23.5);
    expect(nodeRight).toBeLessThanOrEqual(desktopViewport.width - 23.5);
    // Avoids wasting blank space past the left edge of the full stage.
    expect(fullRect.x * t.scale + t.x).toBeLessThanOrEqual(24.5);
  });

  it("falls back to the expanded branch on narrow phone viewports so the top obra is not clipped above the canvas", () => {
    const phoneViewport: ViewportSize = { width: 356, height: 422 };
    const fullRect: Rect = { x: 0, y: 0, width: 652, height: 2039 };
    const rootAndExpandedRect: Rect = { x: 18, y: 20, width: 616, height: 1068 };
    const expandedBranchRect: Rect = { x: 234, y: 20, width: 400, height: 186 };
    const primaryNodeRect: Rect = { x: 234, y: 69, width: 184, height: 88 };

    const t = computeFocusOrFitTransform(
      fullRect,
      [rootAndExpandedRect, expandedBranchRect, primaryNodeRect],
      phoneViewport,
      { padding: 24, minScale: MIN_FIT_SCALE, maxScale: MAX_FIT_SCALE },
    );

    const nodeTop = primaryNodeRect.y * t.scale + t.y;
    const nodeBottom = (primaryNodeRect.y + primaryNodeRect.height) * t.scale + t.y;
    const nodeLeft = primaryNodeRect.x * t.scale + t.x;
    const nodeRight = (primaryNodeRect.x + primaryNodeRect.width) * t.scale + t.x;

    expect(t.scale).toBeGreaterThanOrEqual(MIN_FIT_SCALE);
    expect(nodeTop).toBeGreaterThanOrEqual(23.5);
    expect(nodeBottom).toBeLessThanOrEqual(phoneViewport.height - 23.5);
    expect(nodeLeft).toBeGreaterThanOrEqual(23.5);
    expect(nodeRight).toBeLessThanOrEqual(phoneViewport.width - 23.5);
  });
});

describe("zoomAroundPoint", () => {
  it("keeps the stage point under the pointer stationary while zooming in and out", () => {
    const initial: ViewportTransform = { x: -120, y: 40, scale: 0.8 };
    const anchor = { x: 450, y: 210 };

    const stageXBefore = (anchor.x - initial.x) / initial.scale;
    const stageYBefore = (anchor.y - initial.y) / initial.scale;

    const zoomedIn = zoomAroundPoint(initial, 1.25, anchor);
    expect(zoomedIn.scale).toBe(1.25);
    expect(stageXBefore * zoomedIn.scale + zoomedIn.x).toBeCloseTo(anchor.x, 5);
    expect(stageYBefore * zoomedIn.scale + zoomedIn.y).toBeCloseTo(anchor.y, 5);

    const zoomedOut = zoomAroundPoint(zoomedIn, 0.5, anchor);
    expect(zoomedOut.scale).toBe(0.5);
    expect(stageXBefore * zoomedOut.scale + zoomedOut.x).toBeCloseTo(anchor.x, 5);
    expect(stageYBefore * zoomedOut.scale + zoomedOut.y).toBeCloseTo(anchor.y, 5);
  });

  it("clamps zoom scale to [MIN_ZOOM, MAX_ZOOM] without drifting when already at the limit", () => {
    const atMax: ViewportTransform = { x: 50, y: 30, scale: MAX_ZOOM };
    const next = zoomAroundPoint(atMax, 2.5, { x: 300, y: 200 });
    expect(next).toEqual(atMax);

    const atMin: ViewportTransform = { x: 50, y: 30, scale: MIN_ZOOM };
    const nextMin = zoomAroundPoint(atMin, 0.1, { x: 300, y: 200 });
    expect(nextMin).toEqual(atMin);
  });
});

describe("computePinchTransform", () => {
  it("scales around the pinch midpoint and applies simultaneous two-finger pan", () => {
    const start: ViewportTransform = { x: 100, y: 50, scale: 0.8 };
    const p1 = { x: 200, y: 200 };
    const p2 = { x: 400, y: 200 }; // start mid = (300, 200), dist = 200

    // Spread fingers 1.5x (dist = 300) and shift midpoint by (+40, -20) -> (340, 180)
    const q1 = { x: 190, y: 180 };
    const q2 = { x: 490, y: 180 };

    const stageMidX = (300 - start.x) / start.scale;
    const stageMidY = (200 - start.y) / start.scale;

    const next = computePinchTransform(start, [p1, p2], [q1, q2]);
    expect(next.scale).toBeCloseTo(1.2, 5);
    expect(stageMidX * next.scale + next.x).toBeCloseTo(340, 5);
    expect(stageMidY * next.scale + next.y).toBeCloseTo(180, 5);
  });

  it("clamps pinch scale within [MIN_ZOOM, MAX_ZOOM]", () => {
    const start: ViewportTransform = { x: 0, y: 0, scale: 1 };
    const next = computePinchTransform(
      start,
      [{ x: 100, y: 100 }, { x: 120, y: 100 }],
      [{ x: 10, y: 100 }, { x: 410, y: 100 }],
    );
    expect(next.scale).toBe(MAX_ZOOM);
  });
});

describe("clampTransform", () => {
  const viewport: ViewportSize = { width: 1000, height: 500 };
  const stage: StageBounds = { width: 1600, height: 400 };

  it("allows free movement while keeping a visible margin of the stage inside the viewport", () => {
    const inside = clampTransform({ x: -200, y: 50, scale: 1 }, viewport, stage, { margin: 80 });
    expect(inside).toEqual({ x: -200, y: 50, scale: 1 });

    // Panned way too far left (stage completely off left edge)
    const tooFarLeft = clampTransform({ x: -5000, y: 50, scale: 1 }, viewport, stage, { margin: 80 });
    expect(tooFarLeft.x).toBe(80 - 1600);
    expect(tooFarLeft.x + stage.width).toBe(80);

    // Panned way too far right (stage completely off right edge)
    const tooFarRight = clampTransform({ x: 5000, y: 50, scale: 1 }, viewport, stage, { margin: 80 });
    expect(tooFarRight.x).toBe(1000 - 80);

    // Panned way too far up / down
    const tooFarUp = clampTransform({ x: 0, y: -5000, scale: 1 }, viewport, stage, { margin: 80 });
    expect(tooFarUp.y).toBe(80 - 400);

    const tooFarDown = clampTransform({ x: 0, y: 5000, scale: 1 }, viewport, stage, { margin: 80 });
    expect(tooFarDown.y).toBe(500 - 80);
  });

  it("caps required visible margin when stage is smaller than twice the margin", () => {
    const tinyStage: StageBounds = { width: 100, height: 60 };
    const clamped = clampTransform({ x: -999, y: -999, scale: 1 }, viewport, tinyStage, { margin: 80 });
    expect(clamped.x).toBe(50 - 100);
    expect(clamped.y).toBe(30 - 60);
  });
});

describe("ensureRectVisible", () => {
  const viewport: ViewportSize = { width: 1000, height: 500 };

  it("does not pan when the target rect is already fully inside the padded viewport", () => {
    const current: ViewportTransform = { x: 50, y: 40, scale: 1 };
    const node: Rect = { x: 200, y: 100, width: 196, height: 88 };
    expect(ensureRectVisible(current, node, viewport, 24)).toEqual(current);
  });

  it("pans minimally to bring an off-left or off-right focused node into view without changing scale", () => {
    const current: ViewportTransform = { x: -400, y: 20, scale: 0.8 };
    const offLeftNode: Rect = { x: 50, y: 100, width: 196, height: 88 };
    // Currently at left = 50*0.8 - 400 = -360 (off left edge)
    const adjustedLeft = ensureRectVisible(current, offLeftNode, viewport, 24);
    expect(adjustedLeft.scale).toBe(0.8);
    expect(offLeftNode.x * adjustedLeft.scale + adjustedLeft.x).toBeCloseTo(24, 5);

    const offRightNode: Rect = { x: 1800, y: 100, width: 196, height: 88 };
    const adjustedRight = ensureRectVisible(current, offRightNode, viewport, 24);
    expect(adjustedRight.scale).toBe(0.8);
    expect((offRightNode.x + offRightNode.width) * adjustedRight.scale + adjustedRight.x).toBeCloseTo(
      viewport.width - 24,
      5,
    );
  });
});

describe("hasExceededDragThreshold", () => {
  it("treats jitter under 5px as click and movement >= 5px as drag", () => {
    expect(DRAG_THRESHOLD_PX).toBe(5);
    expect(hasExceededDragThreshold({ x: 10, y: 10 }, { x: 13, y: 13 })).toBe(false); // ~4.24px
    expect(hasExceededDragThreshold({ x: 10, y: 10 }, { x: 14, y: 13 })).toBe(true); // exactly 5px
    expect(hasExceededDragThreshold({ x: 10, y: 10 }, { x: 15, y: 10 })).toBe(true); // 5px horizontal
  });
});
