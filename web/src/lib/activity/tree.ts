import { UNGROUPED_FILTER } from "@/lib/project/partida-filter";
import { projectTabHref } from "@/lib/project/tabs";
import type {
  AccessibleProjectRef,
  ActivityMovement,
  ActivityTreeNode,
  ActivityTreeNodeKind,
} from "./types";

export type { ActivityTreeNode, ActivityTreeNodeKind };

export const DEFAULT_PER_PARENT_CAP = 12;

type NodeBucket = {
  id: string;
  kind: ActivityTreeNodeKind;
  name: string;
  href: string;
  projectId: string;
  seenIds: Set<string>;
  total: number;
  unread: number;
  lastAt: Date | null;
  lastActorName: string | null;
};

type BloqueAcc = {
  bucket: NodeBucket;
  partidas: Map<string, NodeBucket>;
  planos: NodeBucket | null;
};

type SinBloqueAcc = {
  bucket: NodeBucket;
  partidas: Map<string, NodeBucket>;
};

type ObraAcc = {
  bucket: NodeBucket;
  bloques: Map<string, BloqueAcc>;
  sinBloque: SinBloqueAcc | null;
  planos: NodeBucket | null;
  solicitudes: NodeBucket | null;
};

function createBucket(
  id: string,
  kind: ActivityTreeNodeKind,
  name: string,
  href: string,
  projectId: string,
): NodeBucket {
  return {
    id,
    kind,
    name,
    href,
    projectId,
    seenIds: new Set<string>(),
    total: 0,
    unread: 0,
    lastAt: null,
    lastActorName: null,
  };
}

function recordMovement(bucket: NodeBucket, movement: ActivityMovement): void {
  if (bucket.seenIds.has(movement.id)) return;
  bucket.seenIds.add(movement.id);
  bucket.total += 1;
  if (movement.unread) bucket.unread += 1;
  const t = movement.occurredAt.getTime();
  const prev = bucket.lastAt?.getTime() ?? -1;
  if (t > prev || (t === prev && !bucket.lastActorName && movement.actorName)) {
    bucket.lastAt = movement.occurredAt;
    bucket.lastActorName = movement.actorName;
  }
}

function compareNodes(a: ActivityTreeNode, b: ActivityTreeNode): number {
  if (b.unread !== a.unread) return b.unread - a.unread;
  const at = a.lastAt?.getTime() ?? -1;
  const bt = b.lastAt?.getTime() ?? -1;
  if (bt !== at) return bt - at;
  return a.name.localeCompare(b.name);
}

function capChildren(
  nodes: ActivityTreeNode[],
  cap: number,
): { children: ActivityTreeNode[]; hiddenChildren: number; hiddenUnreadChildren: number } {
  const sorted = [...nodes].sort(compareNodes);
  if (sorted.length <= cap) {
    return { children: sorted, hiddenChildren: 0, hiddenUnreadChildren: 0 };
  }
  const hidden = sorted.slice(cap);
  const hiddenUnreadChildren = hidden.filter((n) => n.unread > 0).length;
  return {
    children: sorted.slice(0, cap),
    hiddenChildren: hidden.length,
    hiddenUnreadChildren,
  };
}

function finalizeBucket(
  bucket: NodeBucket,
  rawChildren: ActivityTreeNode[],
  cap: number,
): ActivityTreeNode {
  const { children, hiddenChildren, hiddenUnreadChildren } = capChildren(rawChildren, cap);
  return {
    id: bucket.id,
    kind: bucket.kind,
    name: bucket.name,
    href: bucket.href,
    projectId: bucket.projectId,
    total: bucket.total,
    unread: bucket.unread,
    lastAt: bucket.lastAt,
    lastActorName: bucket.lastActorName,
    children,
    hiddenChildren,
    hiddenUnreadChildren,
  };
}

/**
 * Normalize `movement.links` across a batch of movements so terse
 * `links.partidaIds` / `links.segmentIds` (without `links.partidas` / `links.segments`)
 * always resolve identically in `buildActivityTree` and `nodeMatches`.
 */
export function normalizeActivityLinks(movements: ActivityMovement[]): ActivityMovement[] {
  const segmentNames = new Map<string, string>();
  const partidaNames = new Map<string, string>();
  const partidaSegment = new Map<string, string | null>();

  for (const m of movements) {
    const loc = m.location;
    if (loc) {
      if (loc.segmentId && loc.segmentName) {
        segmentNames.set(loc.segmentId, loc.segmentName);
      }
      if (loc.partidaId) {
        if (loc.partidaName) partidaNames.set(loc.partidaId, loc.partidaName);
        if (loc.segmentId !== undefined) partidaSegment.set(loc.partidaId, loc.segmentId);
      }
    }
    if (m.links?.segments) {
      for (const s of m.links.segments) {
        if (s.name) segmentNames.set(s.id, s.name);
      }
    }
    if (m.links?.partidas) {
      for (const p of m.links.partidas) {
        if (p.name) partidaNames.set(p.id, p.name);
        if (p.segmentId && p.segmentName) segmentNames.set(p.segmentId, p.segmentName);
        partidaSegment.set(p.id, p.segmentId);
      }
    }
  }

  return movements.map((m) => {
    if (!m.links) return m;
    const links = m.links;
    const segMap = new Map<string, string>();
    for (const s of links.segments ?? []) {
      segMap.set(s.id, s.name || segmentNames.get(s.id) || s.id);
    }
    for (const segId of links.segmentIds) {
      if (!segMap.has(segId)) {
        segMap.set(segId, segmentNames.get(segId) || segId);
      }
    }

    const partidaMap = new Map<
      string,
      { id: string; name: string; segmentId: string | null; segmentName: string | null }
    >();
    for (const p of links.partidas ?? []) {
      const segId = p.segmentId ?? partidaSegment.get(p.id) ?? null;
      const segName =
        p.segmentName ?? (segId ? segMap.get(segId) ?? segmentNames.get(segId) ?? null : null);
      if (segId && !segMap.has(segId)) {
        segMap.set(segId, segName ?? segId);
      }
      partidaMap.set(p.id, {
        id: p.id,
        name: p.name || partidaNames.get(p.id) || p.id,
        segmentId: segId,
        segmentName: segName,
      });
    }
    for (const ptId of links.partidaIds) {
      if (partidaMap.has(ptId)) continue;
      const segId = partidaSegment.get(ptId) ?? null;
      const segName = segId ? segMap.get(segId) ?? segmentNames.get(segId) ?? null : null;
      if (segId && !segMap.has(segId)) {
        segMap.set(segId, segName ?? segId);
      }
      partidaMap.set(ptId, {
        id: ptId,
        name: partidaNames.get(ptId) || ptId,
        segmentId: segId,
        segmentName: segName,
      });
    }

    const segmentIds = [...segMap.keys()];
    const partidas = [...partidaMap.values()];
    const partidaIds = partidas.map((p) => p.id);
    const segments = [...segMap.entries()].map(([id, name]) => ({ id, name }));

    return {
      ...m,
      links: {
        segmentIds,
        partidaIds,
        segments,
        partidas,
      },
    };
  });
}

export function buildActivityTree(
  rawMovements: ActivityMovement[],
  projects: AccessibleProjectRef[],
  opts?: { perParentCap?: number; truncated?: boolean },
): ActivityTreeNode[] {
  const cap = Math.max(1, opts?.perParentCap ?? DEFAULT_PER_PARENT_CAP);
  const movements = normalizeActivityLinks(rawMovements);

  // Harvest known names and partida->segment mappings across all movements so
  // even terse links (`segmentIds` / `partidaIds`) resolve human names when available.
  const segmentNames = new Map<string, string>();
  const partidaNames = new Map<string, string>();
  const partidaSegment = new Map<string, string | null>();

  for (const m of movements) {
    const loc = m.location;
    if (loc) {
      if (loc.segmentId && loc.segmentName) {
        segmentNames.set(loc.segmentId, loc.segmentName);
      }
      if (loc.partidaId) {
        if (loc.partidaName) partidaNames.set(loc.partidaId, loc.partidaName);
        if (loc.segmentId !== undefined) partidaSegment.set(loc.partidaId, loc.segmentId);
      }
    }
    if (m.links?.segments) {
      for (const s of m.links.segments) {
        if (s.name) segmentNames.set(s.id, s.name);
      }
    }
    if (m.links?.partidas) {
      for (const p of m.links.partidas) {
        if (p.name) partidaNames.set(p.id, p.name);
        if (p.segmentId && p.segmentName) segmentNames.set(p.segmentId, p.segmentName);
        partidaSegment.set(p.id, p.segmentId);
      }
    }
  }

  const obraMap = new Map<string, ObraAcc>();
  for (const project of projects) {
    obraMap.set(project.id, {
      bucket: createBucket(
        `p:${project.id}`,
        "obra",
        project.name,
        `/app/projects/${project.id}`,
        project.id,
      ),
      bloques: new Map<string, BloqueAcc>(),
      sinBloque: null,
      planos: null,
      solicitudes: null,
    });
  }

  function ensureBloque(obra: ObraAcc, segmentId: string, nameHint?: string | null): BloqueAcc {
    let acc = obra.bloques.get(segmentId);
    if (!acc) {
      const name = nameHint?.trim() || segmentNames.get(segmentId) || segmentId;
      acc = {
        bucket: createBucket(
          `s:${segmentId}`,
          "bloque",
          name,
          projectTabHref(obra.bucket.projectId, "partidas", { block: segmentId }),
          obra.bucket.projectId,
        ),
        partidas: new Map<string, NodeBucket>(),
        planos: null,
      };
      obra.bloques.set(segmentId, acc);
    } else if (nameHint?.trim() && acc.bucket.name === segmentId) {
      acc.bucket.name = nameHint.trim();
    }
    return acc;
  }

  function ensureSinBloque(obra: ObraAcc): SinBloqueAcc {
    if (!obra.sinBloque) {
      obra.sinBloque = {
        bucket: createBucket(
          `nb:${obra.bucket.projectId}`,
          "sin-bloque",
          "Partidas sin bloque",
          projectTabHref(obra.bucket.projectId, "partidas", { block: UNGROUPED_FILTER }),
          obra.bucket.projectId,
        ),
        partidas: new Map<string, NodeBucket>(),
      };
    }
    return obra.sinBloque;
  }

  function ensurePartidaInMap(
    map: Map<string, NodeBucket>,
    projectId: string,
    partidaId: string,
    nameHint?: string | null,
  ): NodeBucket {
    let bucket = map.get(partidaId);
    if (!bucket) {
      const name = nameHint?.trim() || partidaNames.get(partidaId) || partidaId;
      bucket = createBucket(
        `pt:${partidaId}`,
        "partida",
        name,
        `/app/partidas/${partidaId}`,
        projectId,
      );
      map.set(partidaId, bucket);
    } else if (nameHint?.trim() && bucket.name === partidaId) {
      bucket.name = nameHint.trim();
    }
    return bucket;
  }

  function attachPartidaMovement(
    obra: ObraAcc,
    m: ActivityMovement,
    partidaId: string,
    partidaName: string | null,
    segmentId: string | null,
    segmentName: string | null,
  ): void {
    if (segmentId) {
      const bloque = ensureBloque(obra, segmentId, segmentName);
      recordMovement(bloque.bucket, m);
      const pt = ensurePartidaInMap(bloque.partidas, obra.bucket.projectId, partidaId, partidaName);
      recordMovement(pt, m);
    } else {
      const nb = ensureSinBloque(obra);
      recordMovement(nb.bucket, m);
      const pt = ensurePartidaInMap(nb.partidas, obra.bucket.projectId, partidaId, partidaName);
      recordMovement(pt, m);
    }
  }

  for (const m of movements) {
    const obra = obraMap.get(m.projectId);
    if (!obra) continue;

    recordMovement(obra.bucket, m);

    if (m.kind === "documento") {
      const segId = m.location?.segmentId ?? null;
      if (segId) {
        const bloque = ensureBloque(obra, segId, m.location?.segmentName);
        recordMovement(bloque.bucket, m);
        if (!bloque.planos) {
          bloque.planos = createBucket(
            `ps:${segId}`,
            "planos",
            "Planos del bloque",
            projectTabHref(m.projectId, "planos"),
            m.projectId,
          );
        }
        recordMovement(bloque.planos, m);
      } else {
        if (!obra.planos) {
          obra.planos = createBucket(
            `pl:${m.projectId}`,
            "planos",
            "Planos de la obra",
            projectTabHref(m.projectId, "planos"),
            m.projectId,
          );
        }
        recordMovement(obra.planos, m);
      }
      continue;
    }

    if (m.kind === "solicitud") {
      if (!obra.solicitudes) {
        obra.solicitudes = createBucket(
          `sol:${m.projectId}`,
          "solicitudes",
          "Solicitudes",
          projectTabHref(m.projectId, "solicitudes"),
          m.projectId,
        );
      }
      recordMovement(obra.solicitudes, m);

      const links = m.links;
      if (links) {
        const segNameMap = new Map<string, string>(
          (links.segments ?? []).map((s) => [s.id, s.name]),
        );
        for (const segId of links.segmentIds) {
          const bloque = ensureBloque(obra, segId, segNameMap.get(segId));
          recordMovement(bloque.bucket, m);
        }

        if (links.partidas && links.partidas.length > 0) {
          for (const lp of links.partidas) {
            attachPartidaMovement(
              obra,
              m,
              lp.id,
              lp.name,
              lp.segmentId,
              lp.segmentName ?? (lp.segmentId ? segNameMap.get(lp.segmentId) ?? null : null),
            );
          }
        } else {
          for (const ptId of links.partidaIds) {
            const segId = partidaSegment.get(ptId) ?? null;
            attachPartidaMovement(
              obra,
              m,
              ptId,
              partidaNames.get(ptId) ?? null,
              segId,
              segId ? segNameMap.get(segId) ?? segmentNames.get(segId) ?? null : null,
            );
          }
        }
      }
      continue;
    }

    // registro, firma, estructura, informe
    const loc = m.location;
    if (loc?.partidaId) {
      attachPartidaMovement(
        obra,
        m,
        loc.partidaId,
        loc.partidaName,
        loc.segmentId,
        loc.segmentName,
      );
    } else if (loc?.segmentId) {
      const bloque = ensureBloque(obra, loc.segmentId, loc.segmentName);
      recordMovement(bloque.bucket, m);
    }
  }

  const activeObras: ActivityTreeNode[] = [];
  const quietObras: ActivityTreeNode[] = [];

  for (const obra of obraMap.values()) {
    if (obra.bucket.total === 0) {
      quietObras.push(finalizeBucket(obra.bucket, [], cap));
      continue;
    }

    const obraChildren: ActivityTreeNode[] = [];
    for (const bloque of obra.bloques.values()) {
      const bloqueChildren: ActivityTreeNode[] = [];
      for (const pt of bloque.partidas.values()) {
        bloqueChildren.push(finalizeBucket(pt, [], cap));
      }
      if (bloque.planos) {
        bloqueChildren.push(finalizeBucket(bloque.planos, [], cap));
      }
      obraChildren.push(finalizeBucket(bloque.bucket, bloqueChildren, cap));
    }

    if (obra.sinBloque) {
      const nbChildren = [...obra.sinBloque.partidas.values()].map((pt) =>
        finalizeBucket(pt, [], cap),
      );
      obraChildren.push(finalizeBucket(obra.sinBloque.bucket, nbChildren, cap));
    }

    if (obra.planos) {
      obraChildren.push(finalizeBucket(obra.planos, [], cap));
    }

    if (obra.solicitudes) {
      obraChildren.push(finalizeBucket(obra.solicitudes, [], cap));
    }

    activeObras.push(finalizeBucket(obra.bucket, obraChildren, cap));
  }

  activeObras.sort(compareNodes);

  if (quietObras.length > 0) {
    quietObras.sort((a, b) => a.name.localeCompare(b.name));
    if (opts?.truncated) {
      // When any source hit PER_SOURCE_LIMIT, zero rows in the truncated sample
      // does not prove an obra had zero movement; keep those obras out of the
      // "obras sin movimiento" claim.
      activeObras.push(...quietObras);
    } else {
      const cappedQuiet =
        quietObras.length <= cap
          ? { children: quietObras, hiddenChildren: 0 }
          : { children: quietObras.slice(0, cap), hiddenChildren: quietObras.length - cap };
      activeObras.push({
        id: "quiet",
        kind: "quiet-group",
        name:
          quietObras.length === 1
            ? "1 obra sin movimiento"
            : `${quietObras.length} obras sin movimiento`,
        href: "/app/obras",
        projectId: "",
        total: 0,
        unread: 0,
        lastAt: null,
        lastActorName: null,
        children: cappedQuiet.children,
        hiddenChildren: cappedQuiet.hiddenChildren,
        hiddenUnreadChildren: 0,
      });
    }
  }

  return activeObras;
}

export function nodeMatches(movement: ActivityMovement, nodeId: string): boolean {
  const colonIdx = nodeId.indexOf(":");
  if (colonIdx <= 0) return false;
  const prefix = nodeId.slice(0, colonIdx);
  const targetId = nodeId.slice(colonIdx + 1);
  if (!targetId) return false;

  switch (prefix) {
    case "p":
      return movement.projectId === targetId;
    case "s":
      return (
        movement.location?.segmentId === targetId ||
        Boolean(movement.links?.segmentIds.includes(targetId)) ||
        Boolean(movement.links?.partidas?.some((p) => p.segmentId === targetId))
      );
    case "pt":
      return (
        movement.location?.partidaId === targetId ||
        Boolean(movement.links?.partidaIds.includes(targetId)) ||
        Boolean(movement.links?.partidas?.some((p) => p.id === targetId))
      );
    case "pl":
      return (
        movement.projectId === targetId &&
        movement.kind === "documento" &&
        !movement.location?.segmentId
      );
    case "ps":
      return (
        movement.kind === "documento" && movement.location?.segmentId === targetId
      );
    case "sol":
      return movement.projectId === targetId && movement.kind === "solicitud";
    case "nb": {
      if (movement.projectId !== targetId) return false;
      if (movement.location?.partidaId && !movement.location.segmentId) return true;
      if (movement.links?.partidas?.some((p) => !p.segmentId)) return true;
      if (
        movement.links &&
        movement.links.partidaIds.length > 0 &&
        (!movement.links.partidas || movement.links.partidas.length === 0)
      ) {
        return true;
      }
      return false;
    }
    default:
      return false;
  }
}

function subtreeHasUnread(node: ActivityTreeNode): boolean {
  if (node.unread > 0) return true;
  return node.children.some(subtreeHasUnread);
}

/**
 * Returns the node IDs along every path down to the deepest node with unread > 0.
 * Leaf nodes (no children) are excluded since they cannot be expanded.
 */
export function defaultExpanded(roots: ActivityTreeNode[]): string[] {
  const expanded: string[] = [];

  function visit(node: ActivityTreeNode): void {
    if (node.children.length === 0) return;
    if (node.children.some(subtreeHasUnread)) {
      expanded.push(node.id);
      for (const child of node.children) {
        visit(child);
      }
    }
  }

  for (const root of roots) {
    visit(root);
  }
  return expanded;
}

/**
 * Returns the path `[root, ..., target]` for `nodeId`, or `null` if not found.
 */
export function findNodePath(
  roots: ActivityTreeNode[],
  nodeId: string,
): ActivityTreeNode[] | null {
  function search(
    nodes: ActivityTreeNode[],
    trail: ActivityTreeNode[],
  ): ActivityTreeNode[] | null {
    for (const node of nodes) {
      const nextTrail = [...trail, node];
      if (node.id === nodeId) return nextTrail;
      if (node.children.length > 0) {
        const found = search(node.children, nextTrail);
        if (found) return found;
      }
    }
    return null;
  }

  return search(roots, []);
}
