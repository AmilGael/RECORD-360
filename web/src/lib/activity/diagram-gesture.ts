import {
  computePinchTransform,
  DRAG_THRESHOLD_PX,
  hasExceededDragThreshold,
  type Point,
  type ViewportTransform,
} from "./diagram-viewport";

export type DiagramTrackedPointer = {
  id: number;
  client: Point;
  canvas: Point;
};

export type DiagramGestureState =
  | { phase: "idle" }
  | {
      phase: "pending";
      pointerId: number;
      startClient: Point;
      currentClient: Point;
      startCanvas: Point;
      currentCanvas: Point;
      startTransform: ViewportTransform;
      pressedNodeId: string | null;
    }
  | {
      phase: "panning";
      pointerId: number;
      startClient: Point;
      currentClient: Point;
      startCanvas: Point;
      currentCanvas: Point;
      startTransform: ViewportTransform;
    }
  | {
      phase: "pinching";
      pointers: readonly DiagramTrackedPointer[];
      pinchStartPoints: readonly [Point, Point];
      pinchStartTransform: ViewportTransform;
    };

export const INITIAL_DIAGRAM_GESTURE_STATE: DiagramGestureState = { phase: "idle" };

/**
 * Duration (ms) after pointerup during which trailing browser-synthesized
 * clicks (common on mobile touchscreens 50-300ms after touchend/pointerup)
 * are suppressed so a single tap never triggers a duplicate activation.
 */
export const CLICK_SUPPRESSION_WINDOW_MS = 400;

export type ClickSuppressionState = {
  untilMs: number | null;
};

export const INITIAL_CLICK_SUPPRESSION: ClickSuppressionState = { untilMs: null };

export function armClickSuppressionWindow(
  nowMs: number,
  windowMs: number = CLICK_SUPPRESSION_WINDOW_MS,
): ClickSuppressionState {
  return { untilMs: nowMs + windowMs };
}

export function clearClickSuppressionWindow(): ClickSuppressionState {
  return INITIAL_CLICK_SUPPRESSION;
}

export function consumeSuppressedClick(
  state: ClickSuppressionState,
  nowMs: number,
): { suppressed: boolean; next: ClickSuppressionState } {
  if (state.untilMs === null) {
    return { suppressed: false, next: state };
  }
  if (nowMs <= state.untilMs) {
    return { suppressed: true, next: INITIAL_CLICK_SUPPRESSION };
  }
  return { suppressed: false, next: INITIAL_CLICK_SUPPRESSION };
}

export type DiagramGestureAction =
  | {
      type: "pointerdown";
      pointerId: number;
      clientPoint: Point;
      canvasPoint: Point;
      transform: ViewportTransform;
      nodeId: string | null;
    }
  | {
      type: "pointermove";
      pointerId: number;
      clientPoint: Point;
      canvasPoint: Point;
      threshold?: number;
    }
  | {
      type: "pointerup";
      pointerId: number;
      clientPoint?: Point;
      transform: ViewportTransform;
      threshold?: number;
    }
  | {
      type: "pointercancel";
      pointerId: number;
    }
  | {
      type: "lostpointercapture";
      pointerId: number;
    }
  | {
      type: "reset";
    };

export type DiagramGestureTransition = {
  state: DiagramGestureState;
  /** True only while actively panning or pinching (never during idle or pending tap). */
  isDragging: boolean;
  /** Pointer ID to capture via `setPointerCapture` (set ONLY on transition into panning). */
  capturePointerId: number | null;
  /** Pointer ID to release via `releasePointerCapture`, if currently captured. */
  releasePointerId: number | null;
  /** Unclamped next viewport transform produced by panning or pinching. */
  nextTransform: ViewportTransform | null;
  /** Node ID to select when a press+release stays under the drag threshold on a node. */
  selectNodeId: string | null;
  /** True when the trailing browser click from this pointer release should be suppressed. */
  suppressClick: boolean;
};

function cleanZero(n: number): number {
  return Object.is(n, -0) ? 0 : n;
}

export function isGestureDragging(state: DiagramGestureState): boolean {
  return state.phase === "panning" || state.phase === "pinching";
}

function makeTransition(
  state: DiagramGestureState,
  overrides: Partial<Omit<DiagramGestureTransition, "state" | "isDragging">> = {},
): DiagramGestureTransition {
  return {
    state,
    isDragging: isGestureDragging(state),
    capturePointerId: overrides.capturePointerId ?? null,
    releasePointerId: overrides.releasePointerId ?? null,
    nextTransform: overrides.nextTransform ?? null,
    selectNodeId: overrides.selectNodeId ?? null,
    suppressClick: overrides.suppressClick ?? false,
  };
}

/**
 * Pure state-machine reducer for activity tree diagram pointer gestures:
 * - Press starts in `pending` without capturing the pointer or setting dragging state.
 * - Release under `DRAG_THRESHOLD_PX` selects `pressedNodeId` (or leaves selection
 *   unchanged on empty canvas).
 * - Movement at/beyond `DRAG_THRESHOLD_PX` transitions to `panning`, captures the
 *   pointer, applies translation, and suppresses node selection on release.
 * - A second concurrent pointer transitions cleanly to two-finger `pinching`.
 * - `pointercancel`, `lostpointercapture`, and `reset` (e.g. window blur) clear active
 *   drag state without selecting any node.
 */
export function reduceDiagramGesture(
  state: DiagramGestureState,
  action: DiagramGestureAction,
): DiagramGestureTransition {
  switch (action.type) {
    case "reset": {
      if (state.phase === "idle") {
        return makeTransition(state);
      }
      const releasePointerId = state.phase === "panning" ? state.pointerId : null;
      return makeTransition(INITIAL_DIAGRAM_GESTURE_STATE, { releasePointerId });
    }

    case "lostpointercapture": {
      if (state.phase === "panning" && state.pointerId === action.pointerId) {
        return makeTransition(INITIAL_DIAGRAM_GESTURE_STATE, { suppressClick: true });
      }
      return makeTransition(state);
    }

    case "pointercancel": {
      if (state.phase === "idle") {
        return makeTransition(state);
      }
      if (state.phase === "pending") {
        if (state.pointerId !== action.pointerId) return makeTransition(state);
        return makeTransition(INITIAL_DIAGRAM_GESTURE_STATE);
      }
      if (state.phase === "panning") {
        if (state.pointerId !== action.pointerId) return makeTransition(state);
        return makeTransition(INITIAL_DIAGRAM_GESTURE_STATE, {
          releasePointerId: action.pointerId,
          suppressClick: true,
        });
      }
      if (!state.pointers.some((p) => p.id === action.pointerId)) {
        return makeTransition(state);
      }
      return makeTransition(INITIAL_DIAGRAM_GESTURE_STATE, {
        releasePointerId: action.pointerId,
        suppressClick: true,
      });
    }

    case "pointerdown": {
      const nextPending: DiagramGestureState = {
        phase: "pending",
        pointerId: action.pointerId,
        startClient: action.clientPoint,
        currentClient: action.clientPoint,
        startCanvas: action.canvasPoint,
        currentCanvas: action.canvasPoint,
        startTransform: action.transform,
        pressedNodeId: action.nodeId,
      };

      if (state.phase === "idle") {
        return makeTransition(nextPending);
      }

      if (state.phase === "pending") {
        if (state.pointerId === action.pointerId) {
          return makeTransition(nextPending);
        }
        const first: DiagramTrackedPointer = {
          id: state.pointerId,
          client: state.currentClient,
          canvas: state.currentCanvas,
        };
        const second: DiagramTrackedPointer = {
          id: action.pointerId,
          client: action.clientPoint,
          canvas: action.canvasPoint,
        };
        return makeTransition({
          phase: "pinching",
          pointers: [first, second],
          pinchStartPoints: [first.canvas, second.canvas],
          pinchStartTransform: action.transform,
        });
      }

      if (state.phase === "panning") {
        if (state.pointerId === action.pointerId) {
          return makeTransition(nextPending, { releasePointerId: state.pointerId });
        }
        const first: DiagramTrackedPointer = {
          id: state.pointerId,
          client: state.currentClient,
          canvas: state.currentCanvas,
        };
        const second: DiagramTrackedPointer = {
          id: action.pointerId,
          client: action.clientPoint,
          canvas: action.canvasPoint,
        };
        return makeTransition(
          {
            phase: "pinching",
            pointers: [first, second],
            pinchStartPoints: [first.canvas, second.canvas],
            pinchStartTransform: action.transform,
          },
          { releasePointerId: state.pointerId },
        );
      }

      const existingIdx = state.pointers.findIndex((p) => p.id === action.pointerId);
      const entry: DiagramTrackedPointer = {
        id: action.pointerId,
        client: action.clientPoint,
        canvas: action.canvasPoint,
      };
      const nextPointers =
        existingIdx >= 0
          ? state.pointers.map((p, i) => (i === existingIdx ? entry : p))
          : [...state.pointers, entry];
      return makeTransition({ ...state, pointers: nextPointers });
    }

    case "pointermove": {
      if (state.phase === "idle") {
        return makeTransition(state);
      }

      if (state.phase === "pending") {
        if (state.pointerId !== action.pointerId) return makeTransition(state);
        const threshold = action.threshold ?? DRAG_THRESHOLD_PX;
        if (!hasExceededDragThreshold(state.startClient, action.clientPoint, threshold)) {
          return makeTransition({
            ...state,
            currentClient: action.clientPoint,
            currentCanvas: action.canvasPoint,
          });
        }
        const dx = action.clientPoint.x - state.startClient.x;
        const dy = action.clientPoint.y - state.startClient.y;
        const nextTransform: ViewportTransform = {
          x: cleanZero(state.startTransform.x + dx),
          y: cleanZero(state.startTransform.y + dy),
          scale: state.startTransform.scale,
        };
        return makeTransition(
          {
            phase: "panning",
            pointerId: state.pointerId,
            startClient: state.startClient,
            currentClient: action.clientPoint,
            startCanvas: state.startCanvas,
            currentCanvas: action.canvasPoint,
            startTransform: state.startTransform,
          },
          {
            capturePointerId: state.pointerId,
            nextTransform,
          },
        );
      }

      if (state.phase === "panning") {
        if (state.pointerId !== action.pointerId) return makeTransition(state);
        const dx = action.clientPoint.x - state.startClient.x;
        const dy = action.clientPoint.y - state.startClient.y;
        const nextTransform: ViewportTransform = {
          x: cleanZero(state.startTransform.x + dx),
          y: cleanZero(state.startTransform.y + dy),
          scale: state.startTransform.scale,
        };
        return makeTransition(
          {
            ...state,
            currentClient: action.clientPoint,
            currentCanvas: action.canvasPoint,
          },
          { nextTransform },
        );
      }

      const idx = state.pointers.findIndex((p) => p.id === action.pointerId);
      if (idx < 0) return makeTransition(state);
      const nextPointers = state.pointers.map((p, i) =>
        i === idx ? { ...p, client: action.clientPoint, canvas: action.canvasPoint } : p,
      );
      const nextTransform = computePinchTransform(
        state.pinchStartTransform,
        state.pinchStartPoints,
        [nextPointers[0].canvas, nextPointers[1].canvas],
      );
      return makeTransition({ ...state, pointers: nextPointers }, { nextTransform });
    }

    case "pointerup": {
      if (state.phase === "idle") {
        return makeTransition(state);
      }

      if (state.phase === "pending") {
        if (state.pointerId !== action.pointerId) return makeTransition(state);
        const releaseClient = action.clientPoint ?? state.currentClient;
        const threshold = action.threshold ?? DRAG_THRESHOLD_PX;
        const exceeded = hasExceededDragThreshold(state.startClient, releaseClient, threshold);
        if (!exceeded && state.pressedNodeId !== null) {
          return makeTransition(INITIAL_DIAGRAM_GESTURE_STATE, {
            selectNodeId: state.pressedNodeId,
            suppressClick: true,
          });
        }
        if (exceeded) {
          return makeTransition(INITIAL_DIAGRAM_GESTURE_STATE, { suppressClick: true });
        }
        return makeTransition(INITIAL_DIAGRAM_GESTURE_STATE);
      }

      if (state.phase === "panning") {
        if (state.pointerId !== action.pointerId) return makeTransition(state);
        return makeTransition(INITIAL_DIAGRAM_GESTURE_STATE, {
          releasePointerId: action.pointerId,
          suppressClick: true,
        });
      }

      if (!state.pointers.some((p) => p.id === action.pointerId)) {
        return makeTransition(state);
      }
      const remaining = state.pointers.filter((p) => p.id !== action.pointerId);
      if (remaining.length >= 2) {
        return makeTransition(
          {
            phase: "pinching",
            pointers: remaining,
            pinchStartPoints: [remaining[0].canvas, remaining[1].canvas],
            pinchStartTransform: action.transform,
          },
          { releasePointerId: action.pointerId },
        );
      }
      if (remaining.length === 1) {
        const sole = remaining[0];
        return makeTransition(
          {
            phase: "panning",
            pointerId: sole.id,
            startClient: sole.client,
            currentClient: sole.client,
            startCanvas: sole.canvas,
            currentCanvas: sole.canvas,
            startTransform: action.transform,
          },
          { releasePointerId: action.pointerId },
        );
      }
      return makeTransition(INITIAL_DIAGRAM_GESTURE_STATE, {
        releasePointerId: action.pointerId,
        suppressClick: true,
      });
    }
  }
}
