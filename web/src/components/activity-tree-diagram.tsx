"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import type { Dict } from "@/i18n/dictionaries";
import {
  Archive,
  Building,
  ChevronRight,
  ClipboardPlus,
  Crosshair,
  ExternalLink,
  Folder,
  Layers,
  ListIcon,
  Maximize,
  ZoomIn,
  ZoomOut,
} from "@/components/icons";
import { localizedNodeName } from "@/components/activity-tree";
import {
  clampTransform,
  computeBoundingRect,
  computeFitTransform,
  computeFocusOrFitTransform,
  computePinchTransform,
  DEFAULT_ZOOM_STEP,
  DRAG_THRESHOLD_PX,
  ensureRectVisible,
  hasExceededDragThreshold,
  MAX_FIT_SCALE,
  MAX_ZOOM,
  MIN_FIT_SCALE,
  MIN_ZOOM,
  zoomAroundPoint,
  type Point,
  type Rect,
  type ViewportTransform,
} from "@/lib/activity/diagram-viewport";
import { findNodePath } from "@/lib/activity/tree";
import {
  initialDiagramExpanded,
  layoutTree,
  nextDiagramExpandedOnSelect,
  type LayoutTreeInput,
  type LayoutTreeOptions,
} from "@/lib/activity/tree-layout";
import type { ActivityTreeNode, ActivityTreeNodeKind } from "@/lib/activity/types";

export const DIAGRAM_ROOT_ID = "root";

const STAGE_PAD_X = 18;
const STAGE_PAD_Y = 20;
const FIT_PADDING = 24;
const FOCUS_PADDING = 28;

const DESKTOP_LAYOUT: LayoutTreeOptions = {
  nodeWidth: 192,
  nodeHeight: 88,
  hGap: 10,
  vGap: 58,
  orientation: "top-down",
};

const PHONE_LAYOUT: LayoutTreeOptions = {
  nodeWidth: 184,
  nodeHeight: 88,
  hGap: 32,
  vGap: 10,
  orientation: "left-right",
};

type DiagramNodeKind = "root" | ActivityTreeNodeKind | "more";

type DiagramNodeMeta = {
  id: string;
  kind: DiagramNodeKind;
  name: string;
  href: string;
  unread: number;
  total: number;
  hasChildren: boolean;
  childCount: number;
  isExpanded: boolean;
  parentId: string | null;
  visibleChildIds: string[];
};

type PointerSession = {
  pointers: Map<number, Point>;
  dragPointerId: number | null;
  dragStartClient: Point | null;
  dragStartTransform: ViewportTransform | null;
  isDragging: boolean;
  pinchStartPoints: [Point, Point] | null;
  pinchStartTransform: ViewportTransform | null;
  isPinching: boolean;
};

function subscribePhoneMedia(callback: () => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mq = window.matchMedia("(max-width: 639px)");
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function getPhoneSnapshot(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(max-width: 639px)").matches;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function diagramNodeIcon(kind: DiagramNodeKind) {
  switch (kind) {
    case "root":
    case "planos":
      return <Folder size={14} />;
    case "obra":
      return <Building size={14} />;
    case "bloque":
    case "sin-bloque":
      return <Layers size={14} />;
    case "partida":
      return <ListIcon size={14} />;
    case "solicitudes":
      return <ClipboardPlus size={14} />;
    case "quiet-group":
      return <Archive size={14} />;
    case "more":
      return <ExternalLink size={13} />;
  }
}

function collectUnreadLeaves(nodes: ActivityTreeNode[], out: ActivityTreeNode[]): void {
  for (const node of nodes) {
    if (node.unread <= 0) continue;
    const unreadChildren = node.children.filter((c) => c.unread > 0);
    if (unreadChildren.length === 0) {
      out.push(node);
    } else {
      collectUnreadLeaves(unreadChildren, out);
    }
  }
}

function buildEdgePath(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  opts: LayoutTreeOptions,
): string {
  if (opts.orientation === "top-down") {
    const x1 = fromX + opts.nodeWidth / 2;
    const y1 = fromY + opts.nodeHeight;
    const x2 = toX + opts.nodeWidth / 2;
    const y2 = toY;
    const midY = (y1 + y2) / 2;
    return `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
  }
  const x1 = fromX + opts.nodeWidth;
  const y1 = fromY + opts.nodeHeight / 2;
  const x2 = toX;
  const y2 = toY + opts.nodeHeight / 2;
  const midX = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
}

export function ActivityTreeDiagram({
  tree,
  selectedNodeId,
  onSelectNode,
  totalUnread,
  totalMovements,
  t,
}: {
  tree: ActivityTreeNode[];
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string | null) => void;
  totalUnread: number;
  totalMovements: number;
  t: Dict["activity"];
}) {
  const router = useRouter();
  const isPhone = useSyncExternalStore(subscribePhoneMedia, getPhoneSnapshot, () => false);
  const layoutOpts = isPhone ? PHONE_LAYOUT : DESKTOP_LAYOUT;

  const [onlyUnread, setOnlyUnread] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() =>
    initialDiagramExpanded(tree, selectedNodeId),
  );
  const [focusedId, setFocusedId] = useState<string>(selectedNodeId ?? DIAGRAM_ROOT_ID);
  const [transform, setTransform] = useState<ViewportTransform>({ x: 0, y: 0, scale: 1 });
  const [animateTransform, setAnimateTransform] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const canvasRef = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const prevSelectedRef = useRef<string | null>(selectedNodeId);
  const transformRef = useRef<ViewportTransform>(transform);
  const hasInitializedViewportRef = useRef(false);
  const suppressNextClickRef = useRef(false);
  const pointerSessionRef = useRef<PointerSession>({
    pointers: new Map(),
    dragPointerId: null,
    dragStartClient: null,
    dragStartTransform: null,
    isDragging: false,
    pinchStartPoints: null,
    pinchStartTransform: null,
    isPinching: false,
  });

  const selectedPath = useMemo(
    () => (selectedNodeId ? findNodePath(tree, selectedNodeId) : null),
    [tree, selectedNodeId],
  );

  // Sync expansion when selectedNodeId changes externally (e.g. breadcrumb click
  // or browser navigation), revealing the selected bloodline and collapsing siblings.
  useEffect(() => {
    if (prevSelectedRef.current === selectedNodeId) return;
    prevSelectedRef.current = selectedNodeId;
    if (!selectedNodeId) {
      setExpandedIds(initialDiagramExpanded(tree, null));
      setFocusedId(DIAGRAM_ROOT_ID);
      return;
    }
    const path = findNodePath(tree, selectedNodeId);
    if (!path) return;
    const next = new Set<string>();
    for (const node of path) {
      if (node.children.length > 0 || node.hiddenChildren > 0) {
        next.add(node.id);
      }
    }
    setExpandedIds(next);
    setFocusedId(selectedNodeId);
  }, [selectedNodeId, tree]);

  const bloodlineIds = useMemo(() => {
    const ids = new Set<string>([DIAGRAM_ROOT_ID]);
    if (selectedPath) {
      for (const n of selectedPath) ids.add(n.id);
    }
    return ids;
  }, [selectedPath]);

  const unreadLeaves = useMemo(() => {
    const out: ActivityTreeNode[] = [];
    collectUnreadLeaves(tree, out);
    return out;
  }, [tree]);

  // Build visible hierarchy + metadata lookup according to progressive disclosure.
  const { layoutInput, metaById } = useMemo(() => {
    const map = new Map<string, DiagramNodeMeta>();

    function filterChildren(nodes: ActivityTreeNode[]): ActivityTreeNode[] {
      if (!onlyUnread) return nodes;
      return nodes.filter((n) => n.unread > 0 || bloodlineIds.has(n.id));
    }

    function buildBranch(node: ActivityTreeNode, parentId: string): LayoutTreeInput {
      const visibleKids = filterChildren(node.children);
      const showMore = node.hiddenChildren > 0 && !onlyUnread;
      const hasChildren = visibleKids.length > 0 || showMore;
      const isExpanded = hasChildren && expandedIds.has(node.id);

      const childInputs: LayoutTreeInput[] = [];
      const visibleChildIds: string[] = [];

      if (isExpanded) {
        for (const child of visibleKids) {
          visibleChildIds.push(child.id);
          childInputs.push(buildBranch(child, node.id));
        }
        if (showMore) {
          const moreId = `more:${node.id}`;
          visibleChildIds.push(moreId);
          map.set(moreId, {
            id: moreId,
            kind: "more",
            name: t.treeMoreHidden.replace("{count}", String(node.hiddenChildren)),
            href: node.href,
            unread: 0,
            total: 0,
            hasChildren: false,
            childCount: 0,
            isExpanded: false,
            parentId: node.id,
            visibleChildIds: [],
          });
          childInputs.push({ id: moreId, children: [] });
        }
      }

      map.set(node.id, {
        id: node.id,
        kind: node.kind,
        name: localizedNodeName(node, t),
        href: node.href,
        unread: node.unread,
        total: node.total,
        hasChildren,
        childCount: visibleKids.length + (showMore ? node.hiddenChildren : 0),
        isExpanded,
        parentId,
        visibleChildIds,
      });

      return { id: node.id, children: childInputs };
    }

    const topNodes = filterChildren(tree);
    const rootChildren = topNodes.map((n) => buildBranch(n, DIAGRAM_ROOT_ID));
    const rootVisibleIds = topNodes.map((n) => n.id);

    map.set(DIAGRAM_ROOT_ID, {
      id: DIAGRAM_ROOT_ID,
      kind: "root",
      name: t.breadcrumbAll,
      href: "/app/obras",
      unread: totalUnread,
      total: totalMovements,
      hasChildren: topNodes.length > 0,
      childCount: topNodes.length,
      isExpanded: true,
      parentId: null,
      visibleChildIds: rootVisibleIds,
    });

    return {
      layoutInput: { id: DIAGRAM_ROOT_ID, children: rootChildren },
      metaById: map,
    };
  }, [tree, onlyUnread, bloodlineIds, expandedIds, t, totalUnread, totalMovements]);

  const layout = useMemo(() => layoutTree(layoutInput, layoutOpts), [layoutInput, layoutOpts]);

  const posById = useMemo(
    () => new Map(layout.nodes.map((n) => [n.id, n])),
    [layout.nodes],
  );

  // Nodes grouped by depth and ordered along the breadth axis for cousin navigation.
  const nodesByDepth = useMemo(() => {
    const groups = new Map<number, string[]>();
    const sorted = [...layout.nodes].sort((a, b) =>
      a.depth !== b.depth
        ? a.depth - b.depth
        : layoutOpts.orientation === "top-down"
          ? a.x - b.x
          : a.y - b.y,
    );
    for (const n of sorted) {
      const row = groups.get(n.depth) ?? [];
      row.push(n.id);
      groups.set(n.depth, row);
    }
    return groups;
  }, [layout.nodes, layoutOpts.orientation]);

  const stageWidth = layout.width + STAGE_PAD_X * 2;
  const stageHeight = layout.height + STAGE_PAD_Y * 2;

  const activeNodeId =
    selectedNodeId && posById.has(selectedNodeId) ? selectedNodeId : DIAGRAM_ROOT_ID;

  const effectiveFocusedId = useMemo(() => {
    if (posById.has(focusedId)) return focusedId;
    if (posById.has(activeNodeId)) return activeNodeId;
    return DIAGRAM_ROOT_ID;
  }, [focusedId, activeNodeId, posById]);

  const getNodeRect = useCallback(
    (id: string): Rect | null => {
      const pos = posById.get(id);
      if (!pos) return null;
      return {
        x: pos.x + STAGE_PAD_X,
        y: pos.y + STAGE_PAD_Y,
        width: layoutOpts.nodeWidth,
        height: layoutOpts.nodeHeight,
      };
    },
    [posById, layoutOpts.nodeWidth, layoutOpts.nodeHeight],
  );

  const applyTransform = useCallback(
    (next: ViewportTransform, animated: boolean) => {
      const canvas = canvasRef.current;
      const viewport = canvas
        ? { width: canvas.clientWidth, height: canvas.clientHeight }
        : { width: 0, height: 0 };
      const clamped = clampTransform(next, viewport, {
        width: stageWidth,
        height: stageHeight,
      });
      transformRef.current = clamped;
      setAnimateTransform(animated && !prefersReducedMotion());
      setTransform(clamped);
    },
    [stageWidth, stageHeight],
  );

  const getFocusRect = useCallback(
    (targetId: string): Rect | null => {
      const ids = new Set<string>();
      if (targetId === DIAGRAM_ROOT_ID) {
        ids.add(DIAGRAM_ROOT_ID);
        let addedExpanded = false;
        for (const expandedId of expandedIds) {
          if (!posById.has(expandedId)) continue;
          addedExpanded = true;
          ids.add(expandedId);
          const meta = metaById.get(expandedId);
          if (meta) {
            for (const childId of meta.visibleChildIds) {
              if (posById.has(childId)) ids.add(childId);
            }
          }
        }
        if (!addedExpanded) {
          const rootMeta = metaById.get(DIAGRAM_ROOT_ID);
          if (rootMeta) {
            for (const childId of rootMeta.visibleChildIds) {
              if (posById.has(childId)) ids.add(childId);
            }
          }
        }
      } else {
        ids.add(targetId);
        const meta = metaById.get(targetId);
        if (meta) {
          for (const childId of meta.visibleChildIds) {
            if (posById.has(childId)) ids.add(childId);
          }
        }
      }

      const rects: Rect[] = [];
      for (const id of ids) {
        const rect = getNodeRect(id);
        if (rect) rects.push(rect);
      }
      return computeBoundingRect(rects);
    },
    [expandedIds, posById, metaById, getNodeRect],
  );

  const fitAll = useCallback(
    (animated: boolean) => {
      const canvas = canvasRef.current;
      if (!canvas || canvas.clientWidth <= 0 || canvas.clientHeight <= 0) return;
      const viewport = { width: canvas.clientWidth, height: canvas.clientHeight };
      const fullRect: Rect = { x: 0, y: 0, width: stageWidth, height: stageHeight };
      const next = computeFitTransform(fullRect, viewport, {
        padding: FIT_PADDING,
        minScale: MIN_ZOOM,
        maxScale: MAX_FIT_SCALE,
      });
      applyTransform(next, animated);
    },
    [stageWidth, stageHeight, applyTransform],
  );

  const centerOnSelection = useCallback(
    (animated: boolean) => {
      const canvas = canvasRef.current;
      if (!canvas || canvas.clientWidth <= 0 || canvas.clientHeight <= 0) return;
      const viewport = { width: canvas.clientWidth, height: canvas.clientHeight };
      const fullRect: Rect = { x: 0, y: 0, width: stageWidth, height: stageHeight };

      // When quiet-group was explicitly expanded, frame it and its revealed obras.
      const framingId =
        expandedIds.has("quiet") && posById.has("quiet") ? "quiet" : activeNodeId;

      if (framingId === DIAGRAM_ROOT_ID) {
        const focusRect = getFocusRect(DIAGRAM_ROOT_ID);
        const next = computeFocusOrFitTransform(fullRect, focusRect, viewport, {
          padding: FIT_PADDING,
          minScale: MIN_FIT_SCALE,
          maxScale: MAX_FIT_SCALE,
        });
        applyTransform(next, animated);
        return;
      }

      const focusRect = getFocusRect(framingId) ?? fullRect;
      const next = computeFitTransform(focusRect, viewport, {
        padding: FOCUS_PADDING,
        minScale: MIN_FIT_SCALE,
        maxScale: MAX_FIT_SCALE,
      });
      applyTransform(next, animated);
    },
    [stageWidth, stageHeight, expandedIds, posById, activeNodeId, getFocusRect, applyTransform],
  );

  const ensureNodeVisible = useCallback(
    (nodeId: string, animated: boolean) => {
      const canvas = canvasRef.current;
      const rect = getNodeRect(nodeId);
      if (!canvas || !rect || canvas.clientWidth <= 0 || canvas.clientHeight <= 0) return;
      const viewport = { width: canvas.clientWidth, height: canvas.clientHeight };
      const next = ensureRectVisible(transformRef.current, rect, viewport, FOCUS_PADDING);
      applyTransform(next, animated);
    },
    [getNodeRect, applyTransform],
  );

  const handleZoomStep = useCallback(
    (factor: number) => {
      const canvas = canvasRef.current;
      if (!canvas || canvas.clientWidth <= 0 || canvas.clientHeight <= 0) return;
      const anchor = { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 };
      const current = transformRef.current;
      const next = zoomAroundPoint(current, current.scale * factor, anchor);
      applyTransform(next, true);
    },
    [applyTransform],
  );

  // Auto-frame on initial mount and whenever selection, expansion, filter, or orientation changes.
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const canvas = canvasRef.current;
      if (!canvas || canvas.clientWidth <= 0 || canvas.clientHeight <= 0) return;
      const animated = hasInitializedViewportRef.current;
      hasInitializedViewportRef.current = true;
      centerOnSelection(animated);
    });
    return () => cancelAnimationFrame(raf);
  }, [activeNodeId, expandedIds, onlyUnread, layoutOpts.orientation, centerOnSelection]);

  // Keep viewport initialized and clamped across canvas resizes (e.g. sidebar toggle / window resize).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver(() => {
      if (canvas.clientWidth <= 0 || canvas.clientHeight <= 0) return;
      if (!hasInitializedViewportRef.current) {
        hasInitializedViewportRef.current = true;
        centerOnSelection(false);
      } else {
        applyTransform(transformRef.current, false);
      }
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [centerOnSelection, applyTransform]);

  // Native non-passive wheel listener: Ctrl+wheel / trackpad pinch zooms around pointer;
  // plain wheel without Ctrl leaves page scroll completely untouched.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const anchor: Point = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };
      const rawDelta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      const clampedDelta = Math.max(-120, Math.min(120, rawDelta));
      const factor = Math.exp(-clampedDelta * 0.0025);
      const current = transformRef.current;
      const next = zoomAroundPoint(current, current.scale * factor, anchor);
      applyTransform(next, false);
    };

    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [applyTransform]);

  const toCanvasPoint = useCallback((clientPoint: Point): Point => {
    const canvas = canvasRef.current;
    if (!canvas) return clientPoint;
    const rect = canvas.getBoundingClientRect();
    return { x: clientPoint.x - rect.left, y: clientPoint.y - rect.top };
  }, []);

  const handlePointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;

      const target = event.target as HTMLElement | null;
      if (target?.closest("a, button")) return;

      const session = pointerSessionRef.current;
      const clientPoint: Point = { x: event.clientX, y: event.clientY };
      session.pointers.set(event.pointerId, clientPoint);

      if (session.pointers.size === 1) {
        session.dragPointerId = event.pointerId;
        session.dragStartClient = clientPoint;
        session.dragStartTransform = transformRef.current;
        session.isDragging = false;
        session.isPinching = false;
        session.pinchStartPoints = null;
        session.pinchStartTransform = null;
      } else if (session.pointers.size === 2) {
        const pts = [...session.pointers.values()];
        session.isPinching = true;
        session.isDragging = false;
        session.dragPointerId = null;
        session.dragStartClient = null;
        session.dragStartTransform = null;
        session.pinchStartPoints = [toCanvasPoint(pts[0]), toCanvasPoint(pts[1])];
        session.pinchStartTransform = transformRef.current;
        suppressNextClickRef.current = true;
        setIsDragging(true);
      }
    },
    [toCanvasPoint],
  );

  const handlePointerMove = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      const session = pointerSessionRef.current;
      if (!session.pointers.has(event.pointerId)) return;

      const clientPoint: Point = { x: event.clientX, y: event.clientY };
      session.pointers.set(event.pointerId, clientPoint);

      if (
        session.isPinching &&
        session.pinchStartPoints &&
        session.pinchStartTransform &&
        session.pointers.size >= 2
      ) {
        const pts = [...session.pointers.values()];
        const currentCanvasPts: [Point, Point] = [toCanvasPoint(pts[0]), toCanvasPoint(pts[1])];
        const next = computePinchTransform(
          session.pinchStartTransform,
          session.pinchStartPoints,
          currentCanvasPts,
        );
        applyTransform(next, false);
        return;
      }

      if (
        session.dragPointerId === event.pointerId &&
        session.dragStartClient &&
        session.dragStartTransform
      ) {
        if (!session.isDragging) {
          if (!hasExceededDragThreshold(session.dragStartClient, clientPoint, DRAG_THRESHOLD_PX)) {
            return;
          }
          session.isDragging = true;
          suppressNextClickRef.current = true;
          setIsDragging(true);
          try {
            event.currentTarget.setPointerCapture(event.pointerId);
          } catch {
            // Synthetic or detached pointers may not support capture.
          }
        }

        const dx = clientPoint.x - session.dragStartClient.x;
        const dy = clientPoint.y - session.dragStartClient.y;
        applyTransform(
          {
            x: session.dragStartTransform.x + dx,
            y: session.dragStartTransform.y + dy,
            scale: session.dragStartTransform.scale,
          },
          false,
        );
      }
    },
    [applyTransform, toCanvasPoint],
  );

  const finishPointer = useCallback((event: PointerEvent<HTMLDivElement>) => {
    const session = pointerSessionRef.current;
    if (!session.pointers.has(event.pointerId)) return;

    session.pointers.delete(event.pointerId);

    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore release errors for uncaptured pointers.
    }

    if (session.isPinching && session.pointers.size === 1) {
      const [remainingId, remainingPt] = [...session.pointers.entries()][0];
      session.isPinching = false;
      session.pinchStartPoints = null;
      session.pinchStartTransform = null;
      session.dragPointerId = remainingId;
      session.dragStartClient = remainingPt;
      session.dragStartTransform = transformRef.current;
      session.isDragging = true;
      return;
    }

    if (session.pointers.size === 0) {
      const wasGesture = session.isDragging || session.isPinching;
      session.dragPointerId = null;
      session.dragStartClient = null;
      session.dragStartTransform = null;
      session.isDragging = false;
      session.isPinching = false;
      session.pinchStartPoints = null;
      session.pinchStartTransform = null;

      if (wasGesture) {
        setIsDragging(false);
        requestAnimationFrame(() => {
          suppressNextClickRef.current = false;
        });
      }
    }
  }, []);

  const handleCanvasClickCapture = useCallback((event: MouseEvent<HTMLDivElement>) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      event.stopPropagation();
      event.preventDefault();
    }
  }, []);

  const focusNode = useCallback(
    (id: string) => {
      setFocusedId(id);
      requestAnimationFrame(() => {
        const el = nodeRefs.current.get(id);
        el?.focus({ preventScroll: true });
        ensureNodeVisible(id, true);
      });
    },
    [ensureNodeVisible],
  );

  const handleActivateNode = useCallback(
    (id: string) => {
      const meta = metaById.get(id);
      if (!meta) return;

      setFocusedId(id);

      if (meta.kind === "more") {
        router.push(meta.href);
        return;
      }

      if (id === DIAGRAM_ROOT_ID) {
        prevSelectedRef.current = null;
        setExpandedIds(new Set());
        onSelectNode(null);
        return;
      }

      if (meta.kind === "quiet-group") {
        setExpandedIds((prev) =>
          nextDiagramExpandedOnSelect(tree, prev, selectedNodeId, "quiet"),
        );
        return;
      }

      const nextExpanded = nextDiagramExpandedOnSelect(tree, expandedIds, selectedNodeId, id);
      setExpandedIds(nextExpanded);
      prevSelectedRef.current = id;
      if (selectedNodeId !== id) {
        onSelectNode(id);
      }
    },
    [metaById, router, tree, selectedNodeId, expandedIds, onSelectNode],
  );

  const handleNextUnread = useCallback(() => {
    if (unreadLeaves.length === 0) return;
    const currentIdx = selectedNodeId
      ? unreadLeaves.findIndex((n) => n.id === selectedNodeId)
      : -1;
    const nextLeaf = unreadLeaves[(currentIdx + 1) % unreadLeaves.length];
    const nextExpanded = nextDiagramExpandedOnSelect(tree, expandedIds, selectedNodeId, nextLeaf.id);
    setExpandedIds(nextExpanded);
    prevSelectedRef.current = nextLeaf.id;
    onSelectNode(nextLeaf.id);
    setFocusedId(nextLeaf.id);
    requestAnimationFrame(() => {
      nodeRefs.current.get(nextLeaf.id)?.focus({ preventScroll: true });
    });
  }, [unreadLeaves, selectedNodeId, tree, expandedIds, onSelectNode]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>, id: string) => {
      const meta = metaById.get(id);
      const pos = posById.get(id);
      if (!meta || !pos) return;

      const parentKey = isPhone ? "ArrowLeft" : "ArrowUp";
      const childKey = isPhone ? "ArrowRight" : "ArrowDown";
      const prevSiblingKey = isPhone ? "ArrowUp" : "ArrowLeft";
      const nextSiblingKey = isPhone ? "ArrowDown" : "ArrowRight";

      if (event.key === parentKey) {
        event.preventDefault();
        if (meta.parentId && posById.has(meta.parentId)) {
          focusNode(meta.parentId);
        }
        return;
      }

      if (event.key === childKey) {
        event.preventDefault();
        if (meta.visibleChildIds.length > 0) {
          focusNode(meta.visibleChildIds[0]);
        } else if (meta.hasChildren && !meta.isExpanded) {
          handleActivateNode(id);
        }
        return;
      }

      if (event.key === prevSiblingKey || event.key === nextSiblingKey) {
        event.preventDefault();
        const delta = event.key === prevSiblingKey ? -1 : 1;
        const row = nodesByDepth.get(pos.depth) ?? [];
        const idx = row.indexOf(id);
        if (idx >= 0 && idx + delta >= 0 && idx + delta < row.length) {
          focusNode(row[idx + delta]);
        }
        return;
      }

      if (event.key === "Home") {
        event.preventDefault();
        focusNode(DIAGRAM_ROOT_ID);
        return;
      }

      if (event.key === "End") {
        event.preventDefault();
        const last = layout.nodes[layout.nodes.length - 1];
        if (last) focusNode(last.id);
        return;
      }

      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        handleActivateNode(id);
        return;
      }

      if (event.key === "o" || event.key === "O") {
        event.preventDefault();
        router.push(meta.href);
      }
    },
    [metaById, posById, isPhone, focusNode, handleActivateNode, nodesByDepth, layout.nodes, router],
  );

  // Partition edges so bloodline connectors always render above inactive connectors.
  const { inactiveEdges, activeEdges } = useMemo(() => {
    const inactive: { key: string; d: string }[] = [];
    const active: { key: string; d: string }[] = [];
    for (const edge of layout.edges) {
      const from = posById.get(edge.from);
      const to = posById.get(edge.to);
      if (!from || !to) continue;
      const d = buildEdgePath(
        from.x + STAGE_PAD_X,
        from.y + STAGE_PAD_Y,
        to.x + STAGE_PAD_X,
        to.y + STAGE_PAD_Y,
        layoutOpts,
      );
      const isBloodline = bloodlineIds.has(edge.from) && bloodlineIds.has(edge.to);
      const entry = { key: `${edge.from}->${edge.to}`, d };
      if (isBloodline) active.push(entry);
      else inactive.push(entry);
    }
    return { inactiveEdges: inactive, activeEdges: active };
  }, [layout.edges, posById, layoutOpts, bloodlineIds]);

  const zoomPercent = Math.round(transform.scale * 100);

  return (
    <section className="activity-diagram-panel" aria-label={t.diagramLabel}>
      <div className="activity-tree-toolbar activity-diagram-toolbar">
        <div className="activity-tree-toolbar-left">
          <button
            type="button"
            className={`activity-tree-toggle${onlyUnread ? " is-on" : ""}`}
            aria-pressed={onlyUnread}
            onClick={() => setOnlyUnread((prev) => !prev)}
          >
            <span className="activity-unread-dot" aria-hidden="true" />
            <span>{t.treeOnlyUnread}</span>
          </button>

          {unreadLeaves.length > 0 && (
            <button
              type="button"
              className="activity-tree-action is-accent"
              onClick={handleNextUnread}
            >
              <span>{t.treeNextUnread}</span>
              <ChevronRight size={13} />
            </button>
          )}
        </div>

        <div className="activity-tree-toolbar-right">
          <div
            className="activity-diagram-zoom-group"
            role="group"
            aria-label={t.diagramZoomControlsLabel}
          >
            <button
              type="button"
              className="activity-tree-action activity-diagram-icon-btn"
              aria-label={t.diagramZoomOut}
              title={t.diagramZoomOut}
              disabled={transform.scale <= MIN_ZOOM + 0.005}
              onClick={() => handleZoomStep(1 / DEFAULT_ZOOM_STEP)}
            >
              <ZoomOut size={13} />
            </button>
            <span className="activity-diagram-zoom-pct mono tabular" aria-hidden="true">
              {zoomPercent}%
            </span>
            <button
              type="button"
              className="activity-tree-action activity-diagram-icon-btn"
              aria-label={t.diagramZoomIn}
              title={t.diagramZoomIn}
              disabled={transform.scale >= MAX_ZOOM - 0.005}
              onClick={() => handleZoomStep(DEFAULT_ZOOM_STEP)}
            >
              <ZoomIn size={13} />
            </button>
          </div>

          <button
            type="button"
            className="activity-tree-action"
            onClick={() => fitAll(true)}
          >
            <Maximize size={13} />
            <span>{t.diagramFit}</span>
          </button>

          <button
            type="button"
            className="activity-tree-action"
            onClick={() => centerOnSelection(true)}
          >
            <Crosshair size={13} />
            <span>{t.diagramCenter}</span>
          </button>
        </div>
      </div>

      <div
        ref={canvasRef}
        className={`activity-diagram-canvas${isDragging ? " is-dragging" : ""}`}
        style={{
          backgroundPosition: `${Math.round(transform.x)}px ${Math.round(transform.y)}px`,
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
        onClickCapture={handleCanvasClickCapture}
      >
        <div
          role="tree"
          aria-label={t.diagramLabel}
          className={[
            "activity-diagram-stage",
            isPhone ? "is-horizontal" : "is-vertical",
            animateTransform && !isDragging ? "is-animated" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          style={{
            width: `${stageWidth}px`,
            height: `${stageHeight}px`,
            transform: `translate3d(${transform.x}px, ${transform.y}px, 0) scale(${transform.scale})`,
          }}
        >
          <svg
            className="activity-diagram-edges"
            width={stageWidth}
            height={stageHeight}
            viewBox={`0 0 ${stageWidth} ${stageHeight}`}
            aria-hidden="true"
          >
            {inactiveEdges.map((edge) => (
              <path
                key={edge.key}
                d={edge.d}
                className="activity-diagram-edge"
              />
            ))}
            {activeEdges.map((edge) => (
              <path
                key={edge.key}
                d={edge.d}
                className="activity-diagram-edge is-active"
              />
            ))}
          </svg>

          {layout.nodes.map((pos) => {
            const meta = metaById.get(pos.id);
            if (!meta) return null;

            const isSelected = pos.id === activeNodeId;
            const isOnPath = bloodlineIds.has(pos.id);
            const isFocused = pos.id === effectiveFocusedId;
            const isQuiet =
              meta.kind !== "root" &&
              meta.kind !== "more" &&
              meta.unread === 0 &&
              !isSelected;
            const showOpen = isSelected && meta.kind !== "quiet-group" && meta.kind !== "more";

            const ariaParts = [meta.name];
            if (meta.unread > 0) {
              ariaParts.push(t.statUnread.replace("{count}", String(meta.unread)));
            } else if (meta.kind !== "quiet-group" && meta.kind !== "more") {
              ariaParts.push(t.diagramQuietMuted);
            }
            if (meta.total > 0) {
              ariaParts.push(t.diagramTotalCount.replace("{count}", String(meta.total)));
            }

            const left = pos.x + STAGE_PAD_X;
            const top = pos.y + STAGE_PAD_Y;

            return (
              <div
                key={pos.id}
                ref={(el) => {
                  if (el) nodeRefs.current.set(pos.id, el);
                  else nodeRefs.current.delete(pos.id);
                }}
                role="treeitem"
                aria-level={pos.depth + 1}
                aria-selected={isSelected}
                aria-expanded={meta.hasChildren ? meta.isExpanded : undefined}
                aria-label={ariaParts.join(", ")}
                title={meta.name}
                tabIndex={isFocused ? 0 : -1}
                data-node-id={pos.id}
                data-node-kind={meta.kind}
                className={[
                  "activity-diagram-node",
                  `is-kind-${meta.kind}`,
                  isSelected ? "is-selected" : "",
                  isOnPath && !isSelected ? "is-on-path" : "",
                  isQuiet ? "is-quiet" : "",
                  meta.unread > 0 ? "has-unread" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                style={{
                  width: `${layoutOpts.nodeWidth}px`,
                  height: `${layoutOpts.nodeHeight}px`,
                  transform: `translate3d(${left}px, ${top}px, 0)`,
                }}
                onClick={() => handleActivateNode(pos.id)}
                onKeyDown={(e) => handleKeyDown(e, pos.id)}
              >
                <div className="activity-diagram-node-top">
                  <span className="activity-diagram-node-icon" aria-hidden="true">
                    {diagramNodeIcon(meta.kind)}
                  </span>
                  <span className="activity-diagram-node-name">{meta.name}</span>
                  {meta.hasChildren && (
                    <span
                      className={`activity-diagram-node-chevron${meta.isExpanded ? " is-open" : ""}`}
                      aria-hidden="true"
                    >
                      <ChevronRight size={12} />
                    </span>
                  )}
                </div>

                <div className="activity-diagram-node-bottom">
                  <span className="activity-diagram-node-counts mono tabular">
                    {meta.unread > 0 && (
                      <span className="activity-diagram-node-unread">
                        <span className="activity-unread-dot" aria-hidden="true" />
                        <span>{meta.unread}</span>
                      </span>
                    )}
                    {meta.total > 0 && (
                      <span className="activity-diagram-node-total">{meta.total}</span>
                    )}
                    {meta.kind === "quiet-group" && (
                      <span className="activity-diagram-node-total">0</span>
                    )}
                  </span>

                  {showOpen && (
                    <Link
                      href={meta.href}
                      className="activity-diagram-node-open mono"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span>{t.treeOpen}</span>
                      <ExternalLink size={11} />
                    </Link>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
