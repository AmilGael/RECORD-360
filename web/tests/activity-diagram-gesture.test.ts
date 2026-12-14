import { describe, expect, it } from "vitest";
import {
  armClickSuppressionWindow,
  clearClickSuppressionWindow,
  CLICK_SUPPRESSION_WINDOW_MS,
  consumeSuppressedClick,
  INITIAL_CLICK_SUPPRESSION,
  INITIAL_DIAGRAM_GESTURE_STATE,
  isGestureDragging,
  reduceDiagramGesture,
} from "@/lib/activity/diagram-gesture";
import type { ViewportTransform } from "@/lib/activity/diagram-viewport";

const START_TRANSFORM: ViewportTransform = { x: 40, y: 20, scale: 1 };

describe("reduceDiagramGesture", () => {
  it("selects the pressed node on tap without capturing pointer or entering dragging state", () => {
    const down = reduceDiagramGesture(INITIAL_DIAGRAM_GESTURE_STATE, {
      type: "pointerdown",
      pointerId: 1,
      clientPoint: { x: 200, y: 150 },
      canvasPoint: { x: 180, y: 120 },
      transform: START_TRANSFORM,
      nodeId: "p:obra-demo",
    });

    expect(down.state.phase).toBe("pending");
    expect(down.isDragging).toBe(false);
    expect(down.capturePointerId).toBeNull();
    expect(down.nextTransform).toBeNull();
    expect(down.selectNodeId).toBeNull();

    // Small jitter (< 5px) must stay pending without capturing or panning.
    const jitter = reduceDiagramGesture(down.state, {
      type: "pointermove",
      pointerId: 1,
      clientPoint: { x: 203, y: 153 }, // ~4.24px
      canvasPoint: { x: 183, y: 123 },
    });

    expect(jitter.state.phase).toBe("pending");
    expect(jitter.isDragging).toBe(false);
    expect(jitter.capturePointerId).toBeNull();
    expect(jitter.nextTransform).toBeNull();

    const up = reduceDiagramGesture(jitter.state, {
      type: "pointerup",
      pointerId: 1,
      clientPoint: { x: 203, y: 153 },
      transform: START_TRANSFORM,
    });

    expect(up.state).toEqual(INITIAL_DIAGRAM_GESTURE_STATE);
    expect(up.isDragging).toBe(false);
    expect(up.selectNodeId).toBe("p:obra-demo");
    expect(up.suppressClick).toBe(true);
  });

  it("does not select any node when tapping empty canvas", () => {
    const down = reduceDiagramGesture(INITIAL_DIAGRAM_GESTURE_STATE, {
      type: "pointerdown",
      pointerId: 1,
      clientPoint: { x: 50, y: 50 },
      canvasPoint: { x: 50, y: 50 },
      transform: START_TRANSFORM,
      nodeId: null,
    });

    expect(down.state.phase).toBe("pending");
    expect(down.isDragging).toBe(false);
    expect(down.capturePointerId).toBeNull();

    const up = reduceDiagramGesture(down.state, {
      type: "pointerup",
      pointerId: 1,
      clientPoint: { x: 51, y: 51 },
      transform: START_TRANSFORM,
    });

    expect(up.state).toEqual(INITIAL_DIAGRAM_GESTURE_STATE);
    expect(up.isDragging).toBe(false);
    expect(up.selectNodeId).toBeNull();
    expect(up.suppressClick).toBe(false);
  });

  it("starts panning and captures pointer only after exceeding 5px threshold, and never selects on release", () => {
    const down = reduceDiagramGesture(INITIAL_DIAGRAM_GESTURE_STATE, {
      type: "pointerdown",
      pointerId: 7,
      clientPoint: { x: 100, y: 100 },
      canvasPoint: { x: 100, y: 100 },
      transform: START_TRANSFORM,
      nodeId: "p:obra-demo",
    });

    expect(down.capturePointerId).toBeNull();
    expect(down.isDragging).toBe(false);

    // Cross threshold (exactly 5px: dx=3, dy=4).
    const cross = reduceDiagramGesture(down.state, {
      type: "pointermove",
      pointerId: 7,
      clientPoint: { x: 103, y: 104 },
      canvasPoint: { x: 103, y: 104 },
    });

    expect(cross.state.phase).toBe("panning");
    expect(cross.isDragging).toBe(true);
    expect(isGestureDragging(cross.state)).toBe(true);
    expect(cross.capturePointerId).toBe(7);
    expect(cross.nextTransform).toEqual({ x: 43, y: 24, scale: 1 });
    expect(cross.selectNodeId).toBeNull();

    // Continued panning updates transform without re-capturing.
    const pan = reduceDiagramGesture(cross.state, {
      type: "pointermove",
      pointerId: 7,
      clientPoint: { x: 160, y: 85 },
      canvasPoint: { x: 160, y: 85 },
    });

    expect(pan.state.phase).toBe("panning");
    expect(pan.isDragging).toBe(true);
    expect(pan.capturePointerId).toBeNull();
    expect(pan.nextTransform).toEqual({ x: 100, y: 5, scale: 1 });

    // Even if the pointer returns to the starting point before releasing, it stays a pan.
    const back = reduceDiagramGesture(pan.state, {
      type: "pointermove",
      pointerId: 7,
      clientPoint: { x: 100, y: 100 },
      canvasPoint: { x: 100, y: 100 },
    });
    expect(back.state.phase).toBe("panning");

    const up = reduceDiagramGesture(back.state, {
      type: "pointerup",
      pointerId: 7,
      clientPoint: { x: 100, y: 100 },
      transform: START_TRANSFORM,
    });

    expect(up.state).toEqual(INITIAL_DIAGRAM_GESTURE_STATE);
    expect(up.isDragging).toBe(false);
    expect(up.releasePointerId).toBe(7);
    expect(up.selectNodeId).toBeNull();
    expect(up.suppressClick).toBe(true);
  });

  it("does not select a node if pointerup jumps past threshold without an intermediate pointermove", () => {
    const down = reduceDiagramGesture(INITIAL_DIAGRAM_GESTURE_STATE, {
      type: "pointerdown",
      pointerId: 1,
      clientPoint: { x: 100, y: 100 },
      canvasPoint: { x: 100, y: 100 },
      transform: START_TRANSFORM,
      nodeId: "p:obra-demo",
    });

    const up = reduceDiagramGesture(down.state, {
      type: "pointerup",
      pointerId: 1,
      clientPoint: { x: 130, y: 100 },
      transform: START_TRANSFORM,
    });

    expect(up.state).toEqual(INITIAL_DIAGRAM_GESTURE_STATE);
    expect(up.isDragging).toBe(false);
    expect(up.selectNodeId).toBeNull();
    expect(up.suppressClick).toBe(true);
  });

  it("clears dragging and pending state on pointercancel, lostpointercapture, and reset (window blur)", () => {
    // 1. pointercancel during pending tap does not select.
    const pendingDown = reduceDiagramGesture(INITIAL_DIAGRAM_GESTURE_STATE, {
      type: "pointerdown",
      pointerId: 1,
      clientPoint: { x: 100, y: 100 },
      canvasPoint: { x: 100, y: 100 },
      transform: START_TRANSFORM,
      nodeId: "p:obra-demo",
    });
    const cancelledPending = reduceDiagramGesture(pendingDown.state, {
      type: "pointercancel",
      pointerId: 1,
    });
    expect(cancelledPending.state).toEqual(INITIAL_DIAGRAM_GESTURE_STATE);
    expect(cancelledPending.isDragging).toBe(false);
    expect(cancelledPending.selectNodeId).toBeNull();

    // Helper to enter panning state.
    const panning = reduceDiagramGesture(pendingDown.state, {
      type: "pointermove",
      pointerId: 1,
      clientPoint: { x: 140, y: 100 },
      canvasPoint: { x: 140, y: 100 },
    });
    expect(panning.isDragging).toBe(true);

    // 2. pointercancel during panning resets drag and releases pointer.
    const cancelledPan = reduceDiagramGesture(panning.state, {
      type: "pointercancel",
      pointerId: 1,
    });
    expect(cancelledPan.state).toEqual(INITIAL_DIAGRAM_GESTURE_STATE);
    expect(cancelledPan.isDragging).toBe(false);
    expect(cancelledPan.releasePointerId).toBe(1);
    expect(cancelledPan.selectNodeId).toBeNull();
    expect(cancelledPan.suppressClick).toBe(true);

    // 3. lostpointercapture during panning clears dragging state.
    const lostCapture = reduceDiagramGesture(panning.state, {
      type: "lostpointercapture",
      pointerId: 1,
    });
    expect(lostCapture.state).toEqual(INITIAL_DIAGRAM_GESTURE_STATE);
    expect(lostCapture.isDragging).toBe(false);
    expect(lostCapture.selectNodeId).toBeNull();
    expect(lostCapture.suppressClick).toBe(true);

    // 4. reset (window blur / visibility hidden) clears dragging state cleanly.
    const blurred = reduceDiagramGesture(panning.state, { type: "reset" });
    expect(blurred.state).toEqual(INITIAL_DIAGRAM_GESTURE_STATE);
    expect(blurred.isDragging).toBe(false);
    expect(blurred.releasePointerId).toBe(1);
    expect(blurred.selectNodeId).toBeNull();
    expect(blurred.suppressClick).toBe(false);

    // 5. If a new pointerdown arrives with the same pointerId after a missed pointerup, it resets to pending.
    const recoveredDown = reduceDiagramGesture(panning.state, {
      type: "pointerdown",
      pointerId: 1,
      clientPoint: { x: 200, y: 200 },
      canvasPoint: { x: 200, y: 200 },
      transform: START_TRANSFORM,
      nodeId: "p:obra-2",
    });
    expect(recoveredDown.state.phase).toBe("pending");
    expect(recoveredDown.isDragging).toBe(false);
    expect(recoveredDown.releasePointerId).toBe(1);
  });

  it("handles two-finger pinch zoom and transitions cleanly back to pan and idle", () => {
    const t0: ViewportTransform = { x: 100, y: 50, scale: 0.8 };
    const firstDown = reduceDiagramGesture(INITIAL_DIAGRAM_GESTURE_STATE, {
      type: "pointerdown",
      pointerId: 10,
      clientPoint: { x: 200, y: 200 },
      canvasPoint: { x: 200, y: 200 },
      transform: t0,
      nodeId: "p:obra-demo",
    });
    expect(firstDown.state.phase).toBe("pending");
    expect(firstDown.isDragging).toBe(false);

    const secondDown = reduceDiagramGesture(firstDown.state, {
      type: "pointerdown",
      pointerId: 11,
      clientPoint: { x: 400, y: 200 },
      canvasPoint: { x: 400, y: 200 },
      transform: t0,
      nodeId: null,
    });
    expect(secondDown.state.phase).toBe("pinching");
    expect(secondDown.isDragging).toBe(true);

    // Spread second finger out: distance 200 -> 300 (scale 0.8 -> 1.2).
    const pinched = reduceDiagramGesture(secondDown.state, {
      type: "pointermove",
      pointerId: 11,
      clientPoint: { x: 500, y: 200 },
      canvasPoint: { x: 500, y: 200 },
    });
    expect(pinched.state.phase).toBe("pinching");
    expect(pinched.isDragging).toBe(true);
    expect(pinched.nextTransform?.scale).toBeCloseTo(1.2, 5);

    // lostpointercapture during pinch does not abort the active pinch.
    const ignoreLost = reduceDiagramGesture(pinched.state, {
      type: "lostpointercapture",
      pointerId: 10,
    });
    expect(ignoreLost.state.phase).toBe("pinching");
    expect(ignoreLost.isDragging).toBe(true);

    // Lifting one finger continues as pan without selecting the initial node.
    const afterTransform = pinched.nextTransform ?? t0;
    const liftOne = reduceDiagramGesture(pinched.state, {
      type: "pointerup",
      pointerId: 11,
      clientPoint: { x: 500, y: 200 },
      transform: afterTransform,
    });
    expect(liftOne.state.phase).toBe("panning");
    expect(liftOne.isDragging).toBe(true);
    expect(liftOne.selectNodeId).toBeNull();

    // Lifting the last finger returns to idle without selecting.
    const liftLast = reduceDiagramGesture(liftOne.state, {
      type: "pointerup",
      pointerId: 10,
      clientPoint: { x: 200, y: 200 },
      transform: afterTransform,
    });
    expect(liftLast.state).toEqual(INITIAL_DIAGRAM_GESTURE_STATE);
    expect(liftLast.isDragging).toBe(false);
    expect(liftLast.selectNodeId).toBeNull();
    expect(liftLast.suppressClick).toBe(true);
  });

  it("ignores events for unrelated pointer IDs", () => {
    const down = reduceDiagramGesture(INITIAL_DIAGRAM_GESTURE_STATE, {
      type: "pointerdown",
      pointerId: 1,
      clientPoint: { x: 100, y: 100 },
      canvasPoint: { x: 100, y: 100 },
      transform: START_TRANSFORM,
      nodeId: "p:obra-demo",
    });

    const otherMove = reduceDiagramGesture(down.state, {
      type: "pointermove",
      pointerId: 99,
      clientPoint: { x: 300, y: 300 },
      canvasPoint: { x: 300, y: 300 },
    });
    expect(otherMove.state).toBe(down.state);
    expect(otherMove.isDragging).toBe(false);

    const otherUp = reduceDiagramGesture(down.state, {
      type: "pointerup",
      pointerId: 99,
      clientPoint: { x: 100, y: 100 },
      transform: START_TRANSFORM,
    });
    expect(otherUp.state).toBe(down.state);
    expect(otherUp.selectNodeId).toBeNull();
  });
});

describe("diagram click suppression timestamp window", () => {
  it("suppresses delayed synthetic touch clicks within the 400ms window and consumes once", () => {
    expect(CLICK_SUPPRESSION_WINDOW_MS).toBe(400);
    const armed = armClickSuppressionWindow(1000);

    // Delayed touch click 250ms after pointerup is suppressed and clears the window.
    const first = consumeSuppressedClick(armed, 1250);
    expect(first.suppressed).toBe(true);
    expect(first.next).toEqual(INITIAL_CLICK_SUPPRESSION);

    // A subsequent click is not suppressed once consumed.
    const second = consumeSuppressedClick(first.next, 1260);
    expect(second.suppressed).toBe(false);
  });

  it("allows clicks after the window expires or after a new pointerdown clears it", () => {
    const armed = armClickSuppressionWindow(1000);

    // Exact boundary is still suppressed; strictly past expiry is allowed.
    expect(consumeSuppressedClick(armed, 1400).suppressed).toBe(true);
    const expired = consumeSuppressedClick(armed, 1401);
    expect(expired.suppressed).toBe(false);
    expect(expired.next).toEqual(INITIAL_CLICK_SUPPRESSION);

    // Clearing on next pointerdown allows rapid deliberate second taps.
    const cleared = clearClickSuppressionWindow();
    expect(consumeSuppressedClick(cleared, 1050).suppressed).toBe(false);
  });
});
