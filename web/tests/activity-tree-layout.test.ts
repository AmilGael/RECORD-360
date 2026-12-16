import { describe, expect, it } from "vitest";
import {
  initialDiagramExpanded,
  layoutTree,
  nextDiagramExpandedOnSelect,
  type LayoutTreeInput,
  type LayoutTreeOptions,
} from "@/lib/activity/tree-layout";
import type { ActivityTreeNode } from "@/lib/activity/types";

const TOP_DOWN_OPTS: LayoutTreeOptions = {
  nodeWidth: 180,
  nodeHeight: 68,
  hGap: 20,
  vGap: 48,
  orientation: "top-down",
};

const LEFT_RIGHT_OPTS: LayoutTreeOptions = {
  nodeWidth: 170,
  nodeHeight: 64,
  hGap: 40,
  vGap: 16,
  orientation: "left-right",
};

function assertNoSameDepthOverlap(
  nodes: { id: string; x: number; y: number; depth: number }[],
  opts: LayoutTreeOptions,
) {
  const byDepth = new Map<number, { id: string; x: number; y: number }[]>();
  for (const n of nodes) {
    const arr = byDepth.get(n.depth) ?? [];
    arr.push(n);
    byDepth.set(n.depth, arr);
  }

  for (const [, row] of byDepth) {
    if (opts.orientation === "top-down") {
      const sorted = [...row].sort((a, b) => a.x - b.x);
      for (let i = 1; i < sorted.length; i += 1) {
        const prev = sorted[i - 1];
        const curr = sorted[i];
        expect(curr.x - (prev.x + opts.nodeWidth)).toBeGreaterThanOrEqual(opts.hGap - 1e-6);
      }
    } else {
      const sorted = [...row].sort((a, b) => a.y - b.y);
      for (let i = 1; i < sorted.length; i += 1) {
        const prev = sorted[i - 1];
        const curr = sorted[i];
        expect(curr.y - (prev.y + opts.nodeHeight)).toBeGreaterThanOrEqual(opts.vGap - 1e-6);
      }
    }
  }
}

describe("layoutTree", () => {
  it("lays out a single node at (0, 0) with exact node dimensions", () => {
    const root: LayoutTreeInput = { id: "root", children: [] };
    const result = layoutTree(root, TOP_DOWN_OPTS);

    expect(result.nodes).toEqual([{ id: "root", x: 0, y: 0, depth: 0 }]);
    expect(result.edges).toEqual([]);
    expect(result.width).toBe(TOP_DOWN_OPTS.nodeWidth);
    expect(result.height).toBe(TOP_DOWN_OPTS.nodeHeight);
  });

  it("centres a parent directly over its children in top-down orientation", () => {
    const root: LayoutTreeInput = {
      id: "root",
      children: [
        { id: "a" },
        { id: "b" },
        { id: "c" },
      ],
    };

    const result = layoutTree(root, TOP_DOWN_OPTS);
    const byId = new Map(result.nodes.map((n) => [n.id, n]));
    const r = byId.get("root")!;
    const a = byId.get("a")!;
    const b = byId.get("b")!;
    const c = byId.get("c")!;

    const rootCenter = r.x + TOP_DOWN_OPTS.nodeWidth / 2;
    const firstCenter = a.x + TOP_DOWN_OPTS.nodeWidth / 2;
    const lastCenter = c.x + TOP_DOWN_OPTS.nodeWidth / 2;
    expect(rootCenter).toBeCloseTo((firstCenter + lastCenter) / 2, 5);
    expect(r.x).toBeCloseTo(b.x, 5);

    expect(r.y).toBe(0);
    expect(a.y).toBe(TOP_DOWN_OPTS.nodeHeight + TOP_DOWN_OPTS.vGap);
    expect(b.y).toBe(a.y);
    expect(c.y).toBe(a.y);

    expect(result.edges).toEqual([
      { from: "root", to: "a" },
      { from: "root", to: "b" },
      { from: "root", to: "c" },
    ]);
    assertNoSameDepthOverlap(result.nodes, TOP_DOWN_OPTS);
  });

  it("centres a parent over its children in left-right orientation without overlap", () => {
    const root: LayoutTreeInput = {
      id: "root",
      children: [
        { id: "o1", children: [{ id: "b1" }, { id: "b2" }] },
        { id: "o2" },
      ],
    };

    const result = layoutTree(root, LEFT_RIGHT_OPTS);
    const byId = new Map(result.nodes.map((n) => [n.id, n]));
    const r = byId.get("root")!;
    const o1 = byId.get("o1")!;
    const o2 = byId.get("o2")!;
    const b1 = byId.get("b1")!;
    const b2 = byId.get("b2")!;

    expect(r.x).toBe(0);
    expect(o1.x).toBe(LEFT_RIGHT_OPTS.nodeWidth + LEFT_RIGHT_OPTS.hGap);
    expect(o2.x).toBe(o1.x);
    expect(b1.x).toBe(2 * (LEFT_RIGHT_OPTS.nodeWidth + LEFT_RIGHT_OPTS.hGap));
    expect(b2.x).toBe(b1.x);

    const o1CenterY = o1.y + LEFT_RIGHT_OPTS.nodeHeight / 2;
    expect(o1CenterY).toBeCloseTo(
      (b1.y + b2.y + LEFT_RIGHT_OPTS.nodeHeight) / 2,
      5,
    );

    const rCenterY = r.y + LEFT_RIGHT_OPTS.nodeHeight / 2;
    expect(rCenterY).toBeCloseTo(
      (o1.y + o2.y + LEFT_RIGHT_OPTS.nodeHeight) / 2,
      5,
    );

    assertNoSameDepthOverlap(result.nodes, LEFT_RIGHT_OPTS);
    expect(result.width).toBeCloseTo(
      3 * LEFT_RIGHT_OPTS.nodeWidth + 2 * LEFT_RIGHT_OPTS.hGap,
      5,
    );
  });

  it("keeps a deep linear chain aligned along one axis", () => {
    const root: LayoutTreeInput = {
      id: "n0",
      children: [
        {
          id: "n1",
          children: [
            {
              id: "n2",
              children: [
                {
                  id: "n3",
                  children: [{ id: "n4" }],
                },
              ],
            },
          ],
        },
      ],
    };

    const result = layoutTree(root, TOP_DOWN_OPTS);
    expect(result.nodes).toHaveLength(5);
    expect(result.edges).toHaveLength(4);
    for (const node of result.nodes) {
      expect(node.x).toBe(0);
      expect(node.y).toBe(node.depth * (TOP_DOWN_OPTS.nodeHeight + TOP_DOWN_OPTS.vGap));
    }
    expect(result.width).toBe(TOP_DOWN_OPTS.nodeWidth);
    expect(result.height).toBe(5 * TOP_DOWN_OPTS.nodeHeight + 4 * TOP_DOWN_OPTS.vGap);
  });

  it("prevents overlap on wide asymmetric fan-out across multiple depths", () => {
    const root: LayoutTreeInput = {
      id: "root",
      children: [
        {
          id: "o1",
          children: Array.from({ length: 6 }, (_, i) => ({
            id: `o1-b${i}`,
            children: i === 5 ? [{ id: "o1-p1" }, { id: "o1-p2" }, { id: "o1-p3" }] : [],
          })),
        },
        {
          id: "o2",
          children: [
            {
              id: "o2-b0",
              children: [{ id: "o2-p1" }, { id: "o2-p2" }, { id: "o2-p3" }, { id: "o2-p4" }],
            },
          ],
        },
        ...Array.from({ length: 8 }, (_, i) => ({ id: `quiet-${i}` })),
      ],
    };

    const topDown = layoutTree(root, TOP_DOWN_OPTS);
    assertNoSameDepthOverlap(topDown.nodes, TOP_DOWN_OPTS);

    const minX = Math.min(...topDown.nodes.map((n) => n.x));
    const maxRight = Math.max(...topDown.nodes.map((n) => n.x + TOP_DOWN_OPTS.nodeWidth));
    const maxBottom = Math.max(...topDown.nodes.map((n) => n.y + TOP_DOWN_OPTS.nodeHeight));
    expect(minX).toBe(0);
    expect(topDown.width).toBeCloseTo(maxRight, 5);
    expect(topDown.height).toBeCloseTo(maxBottom, 5);

    const leftRight = layoutTree(root, LEFT_RIGHT_OPTS);
    assertNoSameDepthOverlap(leftRight.nodes, LEFT_RIGHT_OPTS);
  });
});

function makeNode(
  id: string,
  kind: ActivityTreeNode["kind"],
  unread: number,
  children: ActivityTreeNode[] = [],
): ActivityTreeNode {
  return {
    id,
    kind,
    name: id,
    href: `/app/${id}`,
    projectId: id,
    total: Math.max(unread, children.reduce((s, c) => s + c.total, 0)),
    unread,
    lastAt: null,
    lastActorName: null,
    children,
    hiddenChildren: 0,
    hiddenUnreadChildren: 0,
  };
}

describe("progressive disclosure helpers", () => {
  const sampleTree: ActivityTreeNode[] = [
    makeNode("p:1", "obra", 5, [
      makeNode("s:1a", "bloque", 3, [makeNode("pt:1", "partida", 3)]),
      makeNode("s:1b", "bloque", 2, [makeNode("pt:2", "partida", 2)]),
    ]),
    makeNode("p:2", "obra", 2, [
      makeNode("s:2a", "bloque", 2, [makeNode("pt:3", "partida", 2)]),
    ]),
    makeNode("quiet", "quiet-group", 0, [makeNode("p:3", "obra", 0)]),
  ];

  it("expands only the top unread obra on initial load when nothing is selected", () => {
    const expanded = initialDiagramExpanded(sampleTree, null);
    expect([...expanded]).toEqual(["p:1"]);
  });

  it("expands the full path to a deep-linked node and its children on initial load", () => {
    const expanded = initialDiagramExpanded(sampleTree, "s:2a");
    expect([...expanded]).toEqual(["p:2", "s:2a"]);
  });

  it("reveals clicked node's children and collapses unrelated sibling subtrees", () => {
    const prev = new Set(["p:1", "s:1a"]);
    const next = nextDiagramExpandedOnSelect(sampleTree, prev, "p:1", "p:2");
    expect([...next]).toEqual(["p:2"]);
  });

  it("collapses an already-selected expanded node when clicked again", () => {
    const prev = new Set(["p:1", "s:1a"]);
    const next = nextDiagramExpandedOnSelect(sampleTree, prev, "s:1a", "s:1a");
    expect([...next]).toEqual(["p:1"]);
  });

  it("expands the first active obra on all-read trees and stays collapsed on all-quiet trees", () => {
    const allReadTree: ActivityTreeNode[] = [
      makeNode("p:read-1", "obra", 0, [makeNode("s:r1", "bloque", 0)]),
      makeNode("p:read-2", "obra", 0, [makeNode("s:r2", "bloque", 0)]),
    ];
    expect([...initialDiagramExpanded(allReadTree, null)]).toEqual(["p:read-1"]);

    const allQuietTree: ActivityTreeNode[] = [
      makeNode("quiet", "quiet-group", 0, [makeNode("p:q1", "obra", 0)]),
    ];
    expect([...initialDiagramExpanded(allQuietTree, null)]).toEqual([]);
  });

  it("toggles quiet-group, preserves bloodline on leaf re-click, and re-expands collapsed selected parent", () => {
    // Quiet toggle open -> collapses siblings, shows only quiet; second click -> empty
    const openQuiet = nextDiagramExpandedOnSelect(sampleTree, new Set(["p:1"]), "p:1", "quiet");
    expect([...openQuiet]).toEqual(["quiet"]);
    const closeQuiet = nextDiagramExpandedOnSelect(sampleTree, openQuiet, "p:1", "quiet");
    expect([...closeQuiet]).toEqual([]);

    // Re-clicking an already-selected leaf keeps its ancestor bloodline open without adding the leaf
    const leafReclick = nextDiagramExpandedOnSelect(sampleTree, new Set(["p:1", "s:1a"]), "pt:1", "pt:1");
    expect([...leafReclick]).toEqual(["p:1", "s:1a"]);

    // Clicking an already-selected collapsed parent re-expands it
    const reexpand = nextDiagramExpandedOnSelect(sampleTree, new Set(["p:1"]), "s:1a", "s:1a");
    expect([...reexpand]).toEqual(["p:1", "s:1a"]);
  });
});
