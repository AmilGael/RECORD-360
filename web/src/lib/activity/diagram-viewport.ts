export type Point = {
  x: number;
  y: number;
};

export type ViewportSize = {
  width: number;
  height: number;
};

export type StageBounds = {
  width: number;
  height: number;
};

export type Rect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type ViewportTransform = {
  x: number;
  y: number;
  scale: number;
};

export type ScaleLimits = {
  minScale?: number;
  maxScale?: number;
};

export type FitOptions = ScaleLimits & {
  padding?: number;
};

export type ClampOptions = ScaleLimits & {
  margin?: number;
};

export const MIN_ZOOM = 0.4;
export const MAX_ZOOM = 1.5;
export const MIN_FIT_SCALE = 0.6;
export const MAX_FIT_SCALE = 1;
export const DEFAULT_ZOOM_STEP = 1.2;
export const DRAG_THRESHOLD_PX = 5;

const DEFAULT_PADDING = 24;
const DEFAULT_VISIBLE_MARGIN = 80;

function cleanZero(n: number): number {
  return Object.is(n, -0) ? 0 : n;
}

/**
 * Clamps a zoom scale factor into `[minScale, maxScale]`, falling back to `1`
 * clamped inside the range if the input is non-finite.
 */
export function clampScale(
  scale: number,
  minScale: number = MIN_ZOOM,
  maxScale: number = MAX_ZOOM,
): number {
  const low = Math.min(minScale, maxScale);
  const high = Math.max(minScale, maxScale);
  if (!Number.isFinite(scale)) {
    return Math.min(high, Math.max(low, 1));
  }
  return Math.min(high, Math.max(low, scale));
}

/**
 * Computes the tight union bounding box of a list of stage-space rectangles.
 */
export function computeBoundingRect(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const r of rects) {
    if (r.x < minX) minX = r.x;
    if (r.y < minY) minY = r.y;
    if (r.x + r.width > maxX) maxX = r.x + r.width;
    if (r.y + r.height > maxY) maxY = r.y + r.height;
  }

  return {
    x: cleanZero(minX),
    y: cleanZero(minY),
    width: cleanZero(Math.max(0, maxX - minX)),
    height: cleanZero(Math.max(0, maxY - minY)),
  };
}

/**
 * Computes a viewport transform (`translate3d(x, y, 0) scale(scale)` with
 * `transform-origin: 0 0`) that fits `target` inside `viewport` (respecting
 * `padding`, `minScale`, and `maxScale`) and centres `target` along both axes.
 */
export function computeFitTransform(
  target: Rect,
  viewport: ViewportSize,
  options: FitOptions = {},
): ViewportTransform {
  const padding = Math.max(0, options.padding ?? DEFAULT_PADDING);
  const minScale = options.minScale ?? MIN_FIT_SCALE;
  const maxScale = options.maxScale ?? MAX_FIT_SCALE;

  if (viewport.width <= 0 || viewport.height <= 0) {
    return { x: 0, y: 0, scale: clampScale(1, minScale, maxScale) };
  }

  const availW = Math.max(1, viewport.width - padding * 2);
  const availH = Math.max(1, viewport.height - padding * 2);
  const targetW = Math.max(1, target.width);
  const targetH = Math.max(1, target.height);

  const rawScale = Math.min(availW / targetW, availH / targetH);
  const scale = clampScale(rawScale, minScale, maxScale);

  const centerX = target.x + target.width / 2;
  const centerY = target.y + target.height / 2;

  return {
    x: cleanZero(viewport.width / 2 - centerX * scale),
    y: cleanZero(viewport.height / 2 - centerY * scale),
    scale,
  };
}

function fitsInViewport(
  rect: Rect,
  scale: number,
  viewport: ViewportSize,
  padding: number,
): boolean {
  const availW = Math.max(1, viewport.width - padding * 2);
  const availH = Math.max(1, viewport.height - padding * 2);
  return rect.width * scale <= availW + 0.5 && rect.height * scale <= availH + 0.5;
}

/**
 * When framing a sub-region `target` inside a larger `bounds`, shifts the
 * transform away from unnecessary empty void outside `bounds` while keeping
 * `target` completely inside the padded viewport.
 */
function pullTransformWithinBounds(
  transform: ViewportTransform,
  target: Rect,
  bounds: Rect,
  viewport: ViewportSize,
  padding: number,
): ViewportTransform {
  const { scale } = transform;
  let { x, y } = transform;
  const availW = Math.max(1, viewport.width - padding * 2);
  const availH = Math.max(1, viewport.height - padding * 2);

  if (bounds.width * scale > availW + 0.5 && target.width * scale <= availW + 0.5) {
    const boundsMinX = viewport.width - padding - (bounds.x + bounds.width) * scale;
    const boundsMaxX = padding - bounds.x * scale;
    const desiredX = Math.min(boundsMaxX, Math.max(boundsMinX, x));
    const targetMinX = padding - target.x * scale;
    const targetMaxX = viewport.width - padding - (target.x + target.width) * scale;
    x = Math.min(targetMaxX, Math.max(targetMinX, desiredX));
  }

  if (bounds.height * scale > availH + 0.5 && target.height * scale <= availH + 0.5) {
    const boundsMinY = viewport.height - padding - (bounds.y + bounds.height) * scale;
    const boundsMaxY = padding - bounds.y * scale;
    const desiredY = Math.min(boundsMaxY, Math.max(boundsMinY, y));
    const targetMinY = padding - target.y * scale;
    const targetMaxY = viewport.height - padding - (target.y + target.height) * scale;
    y = Math.min(targetMaxY, Math.max(targetMinY, desiredY));
  }

  return { x: cleanZero(x), y: cleanZero(y), scale };
}

/**
 * Fits the full diagram when it fits inside the viewport at `>= minScale`.
 * If the full diagram overflows at `minScale`, tries the ordered fallback
 * `focusRect` candidate(s) (broadest to tightest — e.g. root + expanded obra,
 * then the expanded obra branch alone, then the primary node) and picks the
 * broadest region that fits at `>= minScale` so active nodes never get clipped
 * offscreen on large trees or narrow viewports.
 */
export function computeFocusOrFitTransform(
  fullRect: Rect,
  focusRect: Rect | readonly (Rect | null)[] | null,
  viewport: ViewportSize,
  options: FitOptions = {},
): ViewportTransform {
  const padding = Math.max(0, options.padding ?? DEFAULT_PADDING);
  const fullFit = computeFitTransform(fullRect, viewport, options);

  if (!focusRect || viewport.width <= 0 || viewport.height <= 0) {
    return fullFit;
  }

  if (fitsInViewport(fullRect, fullFit.scale, viewport, padding)) {
    return fullFit;
  }

  const candidates = (Array.isArray(focusRect) ? focusRect : [focusRect]).filter(
    (rect): rect is Rect => rect !== null,
  );
  if (candidates.length === 0) {
    return fullFit;
  }

  for (const candidate of candidates) {
    const candidateFit = computeFitTransform(candidate, viewport, options);
    if (fitsInViewport(candidate, candidateFit.scale, viewport, padding)) {
      return pullTransformWithinBounds(candidateFit, candidate, fullRect, viewport, padding);
    }
  }

  const tightest = candidates[candidates.length - 1];
  return computeFitTransform(tightest, viewport, options);
}

/**
 * Zooms to `nextScale` while keeping the stage coordinate currently under
 * viewport-space `anchor` fixed at the exact same viewport pixel.
 */
export function zoomAroundPoint(
  transform: ViewportTransform,
  nextScale: number,
  anchor: Point,
  limits: ScaleLimits = {},
): ViewportTransform {
  const minScale = limits.minScale ?? MIN_ZOOM;
  const maxScale = limits.maxScale ?? MAX_ZOOM;
  const clampedNext = clampScale(nextScale, minScale, maxScale);

  if (Math.abs(clampedNext - transform.scale) < 1e-6) {
    return {
      x: cleanZero(transform.x),
      y: cleanZero(transform.y),
      scale: transform.scale,
    };
  }

  const stageX = (anchor.x - transform.x) / transform.scale;
  const stageY = (anchor.y - transform.y) / transform.scale;

  return {
    x: cleanZero(anchor.x - stageX * clampedNext),
    y: cleanZero(anchor.y - stageY * clampedNext),
    scale: clampedNext,
  };
}

/**
 * Computes a combined pinch-zoom and two-finger pan transform from the initial
 * two touch points and their current viewport-space positions.
 */
export function computePinchTransform(
  startTransform: ViewportTransform,
  startPoints: readonly [Point, Point],
  currentPoints: readonly [Point, Point],
  limits: ScaleLimits = {},
): ViewportTransform {
  const [p1, p2] = startPoints;
  const [q1, q2] = currentPoints;

  const startMidX = (p1.x + p2.x) / 2;
  const startMidY = (p1.y + p2.y) / 2;
  const currMidX = (q1.x + q2.x) / 2;
  const currMidY = (q1.y + q2.y) / 2;

  const startDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const currDist = Math.hypot(q2.x - q1.x, q2.y - q1.y);

  const minScale = limits.minScale ?? MIN_ZOOM;
  const maxScale = limits.maxScale ?? MAX_ZOOM;

  if (startDist < 1) {
    return {
      x: cleanZero(startTransform.x + (currMidX - startMidX)),
      y: cleanZero(startTransform.y + (currMidY - startMidY)),
      scale: clampScale(startTransform.scale, minScale, maxScale),
    };
  }

  const nextScale = clampScale(startTransform.scale * (currDist / startDist), minScale, maxScale);
  const stageMidX = (startMidX - startTransform.x) / startTransform.scale;
  const stageMidY = (startMidY - startTransform.y) / startTransform.scale;

  return {
    x: cleanZero(currMidX - stageMidX * nextScale),
    y: cleanZero(currMidY - stageMidY * nextScale),
    scale: nextScale,
  };
}

/**
 * Clamps pan translation so the user can move freely around the diagram while
 * always keeping at least a visible margin of the stage inside the viewport.
 */
export function clampTransform(
  transform: ViewportTransform,
  viewport: ViewportSize,
  stage: StageBounds,
  options: ClampOptions = {},
): ViewportTransform {
  const scale = clampScale(
    transform.scale,
    options.minScale ?? MIN_ZOOM,
    options.maxScale ?? MAX_ZOOM,
  );

  if (viewport.width <= 0 || viewport.height <= 0) {
    return {
      x: cleanZero(transform.x),
      y: cleanZero(transform.y),
      scale,
    };
  }

  const desiredMargin = Math.max(0, options.margin ?? DEFAULT_VISIBLE_MARGIN);
  const scaledW = Math.max(0, stage.width * scale);
  const scaledH = Math.max(0, stage.height * scale);

  const visibleX = Math.min(desiredMargin, scaledW * 0.5, viewport.width * 0.5);
  const visibleY = Math.min(desiredMargin, scaledH * 0.5, viewport.height * 0.5);

  const minX = visibleX - scaledW;
  const maxX = viewport.width - visibleX;
  const minY = visibleY - scaledH;
  const maxY = viewport.height - visibleY;

  const clampedX = Math.min(maxX, Math.max(minX, transform.x));
  const clampedY = Math.min(maxY, Math.max(minY, transform.y));

  return {
    x: cleanZero(clampedX),
    y: cleanZero(clampedY),
    scale,
  };
}

/**
 * Pans minimally (preserving current zoom scale) so `target` is inside the
 * padded viewport — ideal for keeping keyboard-focused nodes visible.
 */
export function ensureRectVisible(
  transform: ViewportTransform,
  target: Rect,
  viewport: ViewportSize,
  padding: number = DEFAULT_PADDING,
): ViewportTransform {
  if (viewport.width <= 0 || viewport.height <= 0) {
    return transform;
  }

  const { scale } = transform;
  let { x, y } = transform;

  const left = target.x * scale + x;
  const right = (target.x + target.width) * scale + x;
  const top = target.y * scale + y;
  const bottom = (target.y + target.height) * scale + y;

  const paddedW = viewport.width - padding * 2;
  const paddedH = viewport.height - padding * 2;

  if (right - left > paddedW) {
    x = viewport.width / 2 - (target.x + target.width / 2) * scale;
  } else if (left < padding) {
    x += padding - left;
  } else if (right > viewport.width - padding) {
    x += viewport.width - padding - right;
  }

  if (bottom - top > paddedH) {
    y = viewport.height / 2 - (target.y + target.height / 2) * scale;
  } else if (top < padding) {
    y += padding - top;
  } else if (bottom > viewport.height - padding) {
    y += viewport.height - padding - bottom;
  }

  return {
    x: cleanZero(x),
    y: cleanZero(y),
    scale,
  };
}

/**
 * Returns true once pointer movement reaches the drag threshold so small click
 * jitter continues to select nodes rather than initiating a pan.
 */
export function hasExceededDragThreshold(
  start: Point,
  current: Point,
  threshold: number = DRAG_THRESHOLD_PX,
): boolean {
  return Math.hypot(current.x - start.x, current.y - start.y) >= threshold;
}
