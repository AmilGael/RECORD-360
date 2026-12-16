import { findNodePath } from "./tree";
import type { ActivityTreeNode } from "./types";

export type LayoutTreeInput = {
  id: string;
  children?: readonly LayoutTreeInput[];
};

export type LayoutOrientation = "top-down" | "left-right";

export type LayoutTreeOptions = {
  nodeWidth: number;
  nodeHeight: number;
  hGap: number;
  vGap: number;
  orientation: LayoutOrientation;
};

export type LayoutNode = {
  id: string;
  x: number;
  y: number;
  depth: number;
};

export type LayoutEdge = {
  from: string;
  to: string;
};

export type LayoutResult = {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  width: number;
  height: number;
};

type InternalNode = {
  id: string;
  depth: number;
  relX: number;
  shift: number;
  leftContour: number[];
  rightContour: number[];
  children: InternalNode[];
};

function cleanZero(n: number): number {
  return Object.is(n, -0) ? 0 : n;
}

/**
 * Pure Reingold-Tilford style tidy-tree layout (no external dependencies).
 *
 * Guarantees:
 * - Every parent is centred over the span of its children.
 * - No two nodes at the same depth ever overlap; adjacent nodes at the same
 *   depth have at least `hGap` (top-down) or `vGap` (left-right) clearance.
 * - Output coordinates `(x, y)` are top-left box positions normalized so the
 *   bounding box starts at `(0, 0)` with total size `(width, height)`.
 */
export function layoutTree(
  root: LayoutTreeInput,
  opts: LayoutTreeOptions,
): LayoutResult {
  const isTopDown = opts.orientation === "top-down";
  const nodeBreadth = isTopDown ? opts.nodeWidth : opts.nodeHeight;
  const breadthGap = isTopDown ? opts.hGap : opts.vGap;
  const nodeDepth = isTopDown ? opts.nodeHeight : opts.nodeWidth;
  const depthGap = isTopDown ? opts.vGap : opts.hGap;
  const minSep = nodeBreadth + breadthGap;

  function buildSubtree(input: LayoutTreeInput, depth: number): InternalNode {
    const rawChildren = input.children ?? [];
    if (rawChildren.length === 0) {
      return {
        id: input.id,
        depth,
        relX: 0,
        shift: 0,
        leftContour: [0],
        rightContour: [0],
        children: [],
      };
    }

    const laidChildren = rawChildren.map((child) => buildSubtree(child, depth + 1));

    // Place first child at shift = 0, then pack each subsequent sibling cleanly
    // against the combined right contour of all preceding siblings at every depth.
    const mergedLeft = [...laidChildren[0].leftContour];
    const mergedRight = [...laidChildren[0].rightContour];

    for (let i = 1; i < laidChildren.length; i += 1) {
      const child = laidChildren[i];
      const sharedDepths = Math.min(mergedRight.length, child.leftContour.length);
      let shift = -Infinity;
      for (let d = 0; d < sharedDepths; d += 1) {
        const needed = mergedRight[d] - child.leftContour[d] + minSep;
        if (needed > shift) shift = needed;
      }
      if (!Number.isFinite(shift)) shift = minSep;
      child.shift = shift;

      for (let d = 0; d < child.rightContour.length; d += 1) {
        const rightVal = child.rightContour[d] + shift;
        if (d < mergedRight.length) {
          if (rightVal > mergedRight[d]) mergedRight[d] = rightVal;
        } else {
          mergedRight.push(rightVal);
        }
      }

      for (let d = 0; d < child.leftContour.length; d += 1) {
        const leftVal = child.leftContour[d] + shift;
        if (d < mergedLeft.length) {
          if (leftVal < mergedLeft[d]) mergedLeft[d] = leftVal;
        } else {
          mergedLeft.push(leftVal);
        }
      }
    }

    const firstCenter = laidChildren[0].relX + laidChildren[0].shift;
    const lastChild = laidChildren[laidChildren.length - 1];
    const lastCenter = lastChild.relX + lastChild.shift;
    const relX = (firstCenter + lastCenter) / 2;

    return {
      id: input.id,
      depth,
      relX,
      shift: 0,
      leftContour: [relX, ...mergedLeft],
      rightContour: [relX, ...mergedRight],
      children: laidChildren,
    };
  }

  const internalRoot = buildSubtree(root, 0);

  // Collect absolute centers in preorder.
  const rawNodes: { id: string; center: number; depth: number }[] = [];
  const edges: LayoutEdge[] = [];
  let minLeft = Infinity;

  function flatten(node: InternalNode, accShift: number): void {
    const absCenter = node.relX + accShift;
    const leftEdge = absCenter - nodeBreadth / 2;
    if (leftEdge < minLeft) minLeft = leftEdge;
    rawNodes.push({ id: node.id, center: absCenter, depth: node.depth });
    for (const child of node.children) {
      edges.push({ from: node.id, to: child.id });
      flatten(child, accShift + child.shift);
    }
  }

  flatten(internalRoot, 0);

  let maxRight = 0;
  let maxBottom = 0;

  const nodes: LayoutNode[] = rawNodes.map((n) => {
    const breadthPos = cleanZero(n.center - nodeBreadth / 2 - minLeft);
    const depthPos = cleanZero(n.depth * (nodeDepth + depthGap));
    const x = isTopDown ? breadthPos : depthPos;
    const y = isTopDown ? depthPos : breadthPos;
    if (x + opts.nodeWidth > maxRight) maxRight = x + opts.nodeWidth;
    if (y + opts.nodeHeight > maxBottom) maxBottom = y + opts.nodeHeight;
    return { id: n.id, x, y, depth: n.depth };
  });

  return {
    nodes,
    edges,
    width: cleanZero(maxRight),
    height: cleanZero(maxBottom),
  };
}

/**
 * Progressive-disclosure initial expansion for the family-tree diagram:
 * - If a node is selected (e.g. from `?node=`), expand its ancestor path and
 *   the node itself (if it has children) so its bloodline and immediate children
 *   are visible while unrelated siblings stay collapsed.
 * - Otherwise expand only the obra with the most unread (or the first active
 *   obra if everything is caught up), keeping at most ~3 levels on screen.
 */
export function initialDiagramExpanded(
  tree: ActivityTreeNode[],
  selectedNodeId: string | null,
): Set<string> {
  const expanded = new Set<string>();

  if (selectedNodeId) {
    const path = findNodePath(tree, selectedNodeId);
    if (path) {
      for (const node of path) {
        if (node.children.length > 0 || node.hiddenChildren > 0) {
          expanded.add(node.id);
        }
      }
      return expanded;
    }
  }

  const topUnreadObra = tree.find(
    (n) => n.kind === "obra" && n.unread > 0 && (n.children.length > 0 || n.hiddenChildren > 0),
  );
  if (topUnreadObra) {
    expanded.add(topUnreadObra.id);
    return expanded;
  }

  const firstActiveObra = tree.find(
    (n) => n.kind === "obra" && (n.children.length > 0 || n.hiddenChildren > 0),
  );
  if (firstActiveObra) {
    expanded.add(firstActiveObra.id);
  }
  return expanded;
}

/**
 * Compute the next set of expanded node IDs in the diagram when `clickedId` is
 * activated:
 * - Clicking a different node expands its ancestor bloodline plus itself (if it
 *   has children) and collapses unrelated siblings' subtrees.
 * - Clicking the already-selected node toggles its own expansion (collapsing it
 *   and its descendants if open, or re-expanding it if closed).
 * - Clicking `"quiet"` toggles the quiet-group node while collapsing siblings.
 */
export function nextDiagramExpandedOnSelect(
  tree: ActivityTreeNode[],
  prevExpanded: ReadonlySet<string>,
  currentSelectedId: string | null,
  clickedId: string | null,
): Set<string> {
  if (!clickedId) {
    return new Set<string>();
  }

  if (clickedId === "quiet") {
    return prevExpanded.has("quiet") ? new Set<string>() : new Set<string>(["quiet"]);
  }

  const path = findNodePath(tree, clickedId);
  if (!path) return new Set(prevExpanded);

  const clicked = path[path.length - 1];
  const hasChildren = clicked.children.length > 0 || clicked.hiddenChildren > 0;
  const next = new Set<string>();

  // Keep every ancestor on the bloodline open.
  for (let i = 0; i < path.length - 1; i += 1) {
    next.add(path[i].id);
  }

  if (clickedId === currentSelectedId) {
    // Clicking the already-selected node collapses it if open, or opens it if collapsed.
    if (hasChildren && !prevExpanded.has(clickedId)) {
      next.add(clickedId);
    }
  } else if (hasChildren) {
    next.add(clickedId);
  }

  return next;
}
