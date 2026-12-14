"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import { useRouter } from "next/navigation";
import type { Dict, Lang } from "@/i18n/dictionaries";
import {
  Archive,
  ArrowLeft,
  Building,
  ChevronRight,
  ClipboardPlus,
  ExternalLink,
  Folder,
  Layers,
  ListIcon,
} from "@/components/icons";
import { defaultExpanded, findNodePath } from "@/lib/activity/tree";
import type { ActivityTreeNode, ActivityTreeNodeKind } from "@/lib/activity/types";
import { formatTimestamp } from "@/lib/format/datetime";

type VisibleRow =
  | {
      rowKind: "node";
      id: string;
      node: ActivityTreeNode;
      depth: number;
      parentId: string | null;
      ancestorIds: string[];
      hasChildren: boolean;
      isExpanded: boolean;
      posInSet: number;
      setSize: number;
    }
  | {
      rowKind: "more";
      id: string;
      parent: ActivityTreeNode;
      depth: number;
      parentId: string;
      ancestorIds: string[];
      hiddenCount: number;
      posInSet: number;
      setSize: number;
    };

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function localizedNodeName(node: ActivityTreeNode, t: Dict["activity"]): string {
  switch (node.kind) {
    case "sin-bloque":
      return t.treeNoBlock;
    case "planos":
      return node.id.startsWith("ps:") ? t.treeBlockPlans : t.treeSitePlans;
    case "solicitudes":
      return t.treeRequests;
    case "quiet-group": {
      const count = node.children.length + node.hiddenChildren;
      return count === 1
        ? t.treeQuietOne
        : t.treeQuietMany.replace("{count}", String(count));
    }
    default:
      return node.name;
  }
}

function nodeIcon(kind: ActivityTreeNodeKind) {
  switch (kind) {
    case "obra":
      return <Building size={14} />;
    case "bloque":
    case "sin-bloque":
      return <Layers size={14} />;
    case "partida":
      return <ListIcon size={14} />;
    case "planos":
      return <Folder size={14} />;
    case "solicitudes":
      return <ClipboardPlus size={14} />;
    case "quiet-group":
      return <Archive size={14} />;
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

function collectAllExpandableIds(
  nodes: ActivityTreeNode[],
  includeQuiet: boolean,
  out: Set<string>,
): void {
  for (const node of nodes) {
    if (node.children.length === 0) continue;
    if (node.kind === "quiet-group" && !includeQuiet) continue;
    out.add(node.id);
    collectAllExpandableIds(node.children, includeQuiet, out);
  }
}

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

export function ActivityTree({
  tree,
  selectedNodeId,
  onSelectNode,
  totalUnread,
  now,
  lang,
  t,
}: {
  tree: ActivityTreeNode[];
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string | null) => void;
  totalUnread: number;
  now: Date;
  lang: Lang;
  t: Dict["activity"];
}) {
  const router = useRouter();
  const isPhone = useSyncExternalStore(subscribePhoneMedia, getPhoneSnapshot, () => false);

  const selectedPath = useMemo(
    () => (selectedNodeId ? findNodePath(tree, selectedNodeId) : null),
    [tree, selectedNodeId],
  );
  const selectedPathIds = useMemo(
    () => new Set((selectedPath ?? []).map((n) => n.id)),
    [selectedPath],
  );
  const selectedLeaf = selectedPath ? selectedPath[selectedPath.length - 1] : null;

  // Default "Solo novedades" ON when there are unread movements — unless a
  // deep-linked `?node=` points to a quiet branch so we never hide it on load.
  const [onlyUnread, setOnlyUnread] = useState<boolean>(
    () => totalUnread > 0 && (!selectedLeaf || selectedLeaf.unread > 0),
  );

  // Initial expansion: deepest unread paths + ancestors of any selected node.
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => {
    const initial = new Set<string>(defaultExpanded(tree));
    if (selectedPath) {
      for (let i = 0; i < selectedPath.length - 1; i += 1) {
        initial.add(selectedPath[i].id);
      }
    }
    return initial;
  });

  // Phone-only local drill into the quiet-group container (since "quiet" does not filter URL).
  const [phoneQuietDrilled, setPhoneQuietDrilled] = useState(false);

  const [focusedId, setFocusedId] = useState<string | null>(selectedNodeId);
  const itemRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  // Ensure ancestors of externally changed selectedNodeId (e.g. breadcrumb click or back) stay expanded.
  useEffect(() => {
    if (!selectedPath || selectedPath.length <= 1) return;
    setExpandedIds((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (let i = 0; i < selectedPath.length - 1; i += 1) {
        if (!next.has(selectedPath[i].id)) {
          next.add(selectedPath[i].id);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [selectedPath]);

  const unreadLeaves = useMemo(() => {
    const list: ActivityTreeNode[] = [];
    collectUnreadLeaves(tree, list);
    return list;
  }, [tree]);

  const filterVisible = useCallback(
    (nodes: ActivityTreeNode[]): ActivityTreeNode[] =>
      onlyUnread ? nodes.filter((n) => n.unread > 0) : nodes,
    [onlyUnread],
  );

  // Determine the phone drill container:
  // - If drilling into quiet-group locally -> show quiet-group's children
  // - If selected node has visible children -> drill into it
  // - If selected node is a leaf -> drill into its parent (so siblings remain tappable)
  // - Otherwise -> root list
  const phoneDrillNode: ActivityTreeNode | null = useMemo(() => {
    if (!isPhone) return null;
    if (phoneQuietDrilled) {
      const quietNode = tree.find((n) => n.kind === "quiet-group") ?? null;
      if (quietNode && !onlyUnread) return quietNode;
    }
    if (!selectedPath || selectedPath.length === 0) return null;
    const last = selectedPath[selectedPath.length - 1];
    if (filterVisible(last.children).length > 0) return last;
    if (selectedPath.length >= 2) return selectedPath[selectedPath.length - 2];
    return null;
  }, [isPhone, phoneQuietDrilled, tree, onlyUnread, selectedPath, filterVisible]);

  // Flatten visible rows for desktop hierarchical tree OR phone single-level drill view.
  const visibleRows: VisibleRow[] = useMemo(() => {
    const rows: VisibleRow[] = [];

    if (isPhone) {
      const list = phoneDrillNode
        ? filterVisible(phoneDrillNode.children)
        : filterVisible(tree);
      const drillHiddenCount = phoneDrillNode
        ? onlyUnread
          ? phoneDrillNode.hiddenUnreadChildren
          : phoneDrillNode.hiddenChildren
        : 0;
      const setSize = list.length + (phoneDrillNode && drillHiddenCount > 0 ? 1 : 0);
      list.forEach((node, i) => {
        const visibleKids = filterVisible(node.children);
        rows.push({
          rowKind: "node",
          id: node.id,
          node,
          depth: 0,
          parentId: phoneDrillNode?.id ?? null,
          ancestorIds: [],
          hasChildren: visibleKids.length > 0 || (node.kind === "quiet-group" && node.children.length > 0),
          isExpanded: false,
          posInSet: i + 1,
          setSize,
        });
      });
      if (phoneDrillNode && drillHiddenCount > 0) {
        rows.push({
          rowKind: "more",
          id: `more:${phoneDrillNode.id}`,
          parent: phoneDrillNode,
          depth: 0,
          parentId: phoneDrillNode.id,
          ancestorIds: [],
          hiddenCount: drillHiddenCount,
          posInSet: list.length + 1,
          setSize,
        });
      }
      return rows;
    }

    function walk(
      nodes: ActivityTreeNode[],
      depth: number,
      parentId: string | null,
      ancestorIds: string[],
      extraSiblingCount: number,
    ): void {
      const shown = filterVisible(nodes);
      const setSize = shown.length + extraSiblingCount;
      shown.forEach((node, i) => {
        const visibleKids = filterVisible(node.children);
        const hiddenCount = onlyUnread ? node.hiddenUnreadChildren : node.hiddenChildren;
        const hasChildren = visibleKids.length > 0 || hiddenCount > 0;
        const isExpanded = hasChildren && expandedIds.has(node.id);
        rows.push({
          rowKind: "node",
          id: node.id,
          node,
          depth,
          parentId,
          ancestorIds,
          hasChildren,
          isExpanded,
          posInSet: i + 1,
          setSize,
        });
        if (isExpanded) {
          const nextAncestors = [...ancestorIds, node.id];
          const childMoreCount = hiddenCount > 0 ? 1 : 0;
          walk(node.children, depth + 1, node.id, nextAncestors, childMoreCount);
          if (hiddenCount > 0) {
            const childSetSize = visibleKids.length + 1;
            rows.push({
              rowKind: "more",
              id: `more:${node.id}`,
              parent: node,
              depth: depth + 1,
              parentId: node.id,
              ancestorIds: nextAncestors,
              hiddenCount,
              posInSet: childSetSize,
              setSize: childSetSize,
            });
          }
        }
      });
    }

    walk(tree, 0, null, [], 0);
    return rows;
  }, [isPhone, phoneDrillNode, tree, filterVisible, expandedIds, onlyUnread]);

  const effectiveFocusedId = useMemo(() => {
    if (focusedId && visibleRows.some((r) => r.id === focusedId)) return focusedId;
    if (selectedNodeId && visibleRows.some((r) => r.id === selectedNodeId)) return selectedNodeId;
    return visibleRows[0]?.id ?? null;
  }, [focusedId, selectedNodeId, visibleRows]);

  const focusRow = useCallback((id: string) => {
    setFocusedId(id);
    requestAnimationFrame(() => {
      const el = itemRefs.current.get(id);
      el?.focus();
    });
  }, []);

  const toggleExpand = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleExpandAll = useCallback(() => {
    const next = new Set<string>();
    const hasActive = tree.some((n) => n.kind !== "quiet-group" && n.children.length > 0);
    collectAllExpandableIds(tree, !hasActive, next);
    setExpandedIds(next);
  }, [tree]);

  const handleCollapseAll = useCallback(() => {
    setExpandedIds(new Set());
  }, []);

  const handleNextUnread = useCallback(() => {
    if (unreadLeaves.length === 0) return;
    const currentIdx = selectedNodeId
      ? unreadLeaves.findIndex((n) => n.id === selectedNodeId)
      : -1;
    const nextLeaf = unreadLeaves[(currentIdx + 1) % unreadLeaves.length];
    const path = findNodePath(tree, nextLeaf.id);
    if (path) {
      setExpandedIds((prev) => {
        const next = new Set(prev);
        for (let i = 0; i < path.length - 1; i += 1) {
          next.add(path[i].id);
        }
        return next;
      });
    }
    setPhoneQuietDrilled(false);
    onSelectNode(nextLeaf.id);
    focusRow(nextLeaf.id);
  }, [unreadLeaves, selectedNodeId, tree, onSelectNode, focusRow]);

  const handleRowActivate = useCallback(
    (row: VisibleRow) => {
      if (row.rowKind === "more") {
        router.push(row.parent.href);
        return;
      }
      const { node } = row;
      setFocusedId(node.id);
      if (node.kind === "quiet-group") {
        if (isPhone) {
          setPhoneQuietDrilled(true);
        } else {
          toggleExpand(node.id);
        }
        return;
      }
      if (!isPhone && row.hasChildren && !row.isExpanded) {
        setExpandedIds((prev) => {
          const next = new Set(prev);
          next.add(node.id);
          return next;
        });
      }
      setPhoneQuietDrilled(false);
      onSelectNode(node.id);
    },
    [isPhone, onSelectNode, router, toggleExpand],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>, rowIndex: number) => {
      if (event.target !== event.currentTarget) return;
      const row = visibleRows[rowIndex];
      if (!row) return;

      switch (event.key) {
        case "ArrowDown": {
          event.preventDefault();
          const next = visibleRows[Math.min(rowIndex + 1, visibleRows.length - 1)];
          if (next) focusRow(next.id);
          return;
        }
        case "ArrowUp": {
          event.preventDefault();
          const prev = visibleRows[Math.max(rowIndex - 1, 0)];
          if (prev) focusRow(prev.id);
          return;
        }
        case "Home": {
          event.preventDefault();
          if (visibleRows[0]) focusRow(visibleRows[0].id);
          return;
        }
        case "End": {
          event.preventDefault();
          const last = visibleRows[visibleRows.length - 1];
          if (last) focusRow(last.id);
          return;
        }
        case "ArrowRight": {
          event.preventDefault();
          if (row.rowKind !== "node" || !row.hasChildren) return;
          if (isPhone) {
            handleRowActivate(row);
            return;
          }
          if (!row.isExpanded) {
            toggleExpand(row.id);
          } else {
            const next = visibleRows[rowIndex + 1];
            if (next && next.parentId === row.id) {
              focusRow(next.id);
            }
          }
          return;
        }
        case "ArrowLeft": {
          event.preventDefault();
          if (isPhone && phoneDrillNode) {
            if (phoneQuietDrilled) {
              setPhoneQuietDrilled(false);
              return;
            }
            const parentIdx = selectedPath
              ? selectedPath.findIndex((n) => n.id === phoneDrillNode.id) - 1
              : -1;
            onSelectNode(parentIdx >= 0 && selectedPath ? selectedPath[parentIdx].id : null);
            return;
          }
          if (row.rowKind === "node" && row.hasChildren && row.isExpanded) {
            toggleExpand(row.id);
          } else if (row.parentId) {
            focusRow(row.parentId);
          }
          return;
        }
        case "Enter":
        case " ": {
          event.preventDefault();
          handleRowActivate(row);
          return;
        }
        case "o":
        case "O": {
          event.preventDefault();
          const href = row.rowKind === "node" ? row.node.href : row.parent.href;
          router.push(href);
          return;
        }
      }
    },
    [
      visibleRows,
      focusRow,
      isPhone,
      handleRowActivate,
      toggleExpand,
      phoneDrillNode,
      phoneQuietDrilled,
      selectedPath,
      onSelectNode,
      router,
    ],
  );

  const handlePhoneBack = useCallback(() => {
    if (phoneQuietDrilled) {
      setPhoneQuietDrilled(false);
      return;
    }
    if (!phoneDrillNode || !selectedPath) {
      onSelectNode(null);
      return;
    }
    const idx = selectedPath.findIndex((n) => n.id === phoneDrillNode.id);
    if (idx <= 0) {
      onSelectNode(null);
    } else {
      onSelectNode(selectedPath[idx - 1].id);
    }
  }, [phoneQuietDrilled, phoneDrillNode, selectedPath, onSelectNode]);

  return (
    <section className="activity-tree-panel" aria-label={t.treeTitle}>
      <div className="activity-tree-toolbar">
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

        {!isPhone && (
          <div className="activity-tree-toolbar-right">
            <button
              type="button"
              className="activity-tree-action"
              onClick={handleExpandAll}
            >
              {t.treeExpandAll}
            </button>
            <button
              type="button"
              className="activity-tree-action"
              onClick={handleCollapseAll}
            >
              {t.treeCollapseAll}
            </button>
          </div>
        )}
      </div>

      {isPhone && phoneDrillNode && (
        <div className="activity-tree-drill-bar">
          <button
            type="button"
            className="activity-tree-drill-back"
            onClick={handlePhoneBack}
          >
            <ArrowLeft size={14} />
            <span>{t.treeBack}</span>
          </button>
          <span className="activity-tree-drill-title">
            {localizedNodeName(phoneDrillNode, t)}
          </span>
          <button
            type="button"
            className="activity-tree-drill-open mono"
            onClick={() => router.push(phoneDrillNode.href)}
          >
            <span>{t.treeOpen}</span>
            <ExternalLink size={12} />
          </button>
        </div>
      )}

      {visibleRows.length === 0 ? (
        <div className="activity-tree-empty">
          <p className="activity-tree-empty-text">
            {onlyUnread ? t.treeEmptyUnread : t.siteNoMovement}
          </p>
          {onlyUnread && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setOnlyUnread(false)}
            >
              {t.treeShowAll}
            </button>
          )}
        </div>
      ) : (
        <div
          role="tree"
          aria-label={t.treeLabel}
          className="activity-tree-list"
        >
          {visibleRows.map((row, idx) => {
            const isFocused = row.id === effectiveFocusedId;

            if (row.rowKind === "more") {
              const moreLabel = t.treeMoreHidden.replace("{count}", String(row.hiddenCount));
              return (
                <div
                  key={row.id}
                  ref={(el) => {
                    if (el) itemRefs.current.set(row.id, el);
                    else itemRefs.current.delete(row.id);
                  }}
                  role="treeitem"
                  aria-level={row.depth + 1}
                  aria-posinset={row.posInSet}
                  aria-setsize={row.setSize}
                  aria-selected={false}
                  aria-label={moreLabel}
                  tabIndex={isFocused ? 0 : -1}
                  className="activity-tree-row is-more"
                  onClick={() => router.push(row.parent.href)}
                  onKeyDown={(e) => handleKeyDown(e, idx)}
                >
                  {row.depth > 0 && (
                    <span className="activity-tree-guides" aria-hidden="true">
                      {row.ancestorIds.map((ancId) => (
                        <span
                          key={ancId}
                          className={`activity-tree-guide${selectedPathIds.has(ancId) ? " is-active" : ""}`}
                        />
                      ))}
                    </span>
                  )}
                  <span className="activity-tree-chevron-spacer" aria-hidden="true" />
                  <span className="activity-tree-more-label mono">
                    {moreLabel}
                  </span>
                  <span className="activity-tree-open mono" aria-hidden="true">
                    <span>{t.treeOpen}</span>
                    <ExternalLink size={11} />
                  </span>
                </div>
              );
            }

            const { node, depth, ancestorIds, hasChildren, isExpanded } = row;
            const displayName = localizedNodeName(node, t);
            const isSelected = selectedNodeId === node.id;
            const isQuiet = node.unread === 0;
            const isQuietGroup = node.kind === "quiet-group";
            const initials = node.lastActorName ? initialsOf(node.lastActorName) : "";

            const ariaParts = [displayName];
            if (node.unread > 0) {
              ariaParts.push(t.statUnread.replace("{count}", String(node.unread)));
            } else if (!isQuietGroup) {
              ariaParts.push(t.diagramQuietMuted);
            }
            if (node.total > 0) {
              ariaParts.push(t.diagramTotalCount.replace("{count}", String(node.total)));
            }

            return (
              <div
                key={node.id}
                ref={(el) => {
                  if (el) itemRefs.current.set(node.id, el);
                  else itemRefs.current.delete(node.id);
                }}
                role="treeitem"
                aria-level={depth + 1}
                aria-posinset={row.posInSet}
                aria-setsize={row.setSize}
                aria-expanded={hasChildren ? isExpanded : undefined}
                aria-selected={isSelected}
                aria-label={ariaParts.join(", ")}
                tabIndex={isFocused ? 0 : -1}
                className={[
                  "activity-tree-row",
                  `is-kind-${node.kind}`,
                  isSelected ? "is-selected" : "",
                  isQuiet ? "is-quiet" : "has-unread",
                  isQuietGroup ? "is-quiet-group" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                onClick={() => handleRowActivate(row)}
                onKeyDown={(e) => handleKeyDown(e, idx)}
              >
                {depth > 0 && (
                  <span className="activity-tree-guides" aria-hidden="true">
                    {ancestorIds.map((ancId) => (
                      <span
                        key={ancId}
                        className={`activity-tree-guide${selectedPathIds.has(ancId) ? " is-active" : ""}`}
                      />
                    ))}
                  </span>
                )}

                {hasChildren ? (
                  <span
                    className={`activity-tree-chevron${isExpanded ? " is-open" : ""}`}
                    aria-hidden="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isPhone) {
                        handleRowActivate(row);
                      } else {
                        toggleExpand(node.id);
                        setFocusedId(node.id);
                      }
                    }}
                  >
                    <ChevronRight size={13} />
                  </span>
                ) : (
                  <span className="activity-tree-chevron-spacer" aria-hidden="true" />
                )}

                <span className="activity-tree-icon" aria-hidden="true">
                  {nodeIcon(node.kind)}
                </span>

                <span className="activity-tree-name">{displayName}</span>

                {!isQuietGroup && (
                  <span className="activity-tree-meta">
                    {node.lastAt && (
                      <span className="activity-tree-time mono nowrap">
                        {formatTimestamp(node.lastAt, lang, now)}
                      </span>
                    )}
                    {initials && (
                      <span
                        className="activity-tree-initials mono"
                        title={node.lastActorName ?? undefined}
                      >
                        {initials}
                      </span>
                    )}
                    {node.unread > 0 && (
                      <span className="activity-tree-unread mono tabular">
                        <span className="activity-unread-dot" aria-hidden="true" />
                        <span>{node.unread}</span>
                      </span>
                    )}
                    {node.total > 0 && (
                      <span className="activity-tree-total mono tabular">
                        {node.total}
                      </span>
                    )}
                  </span>
                )}

                <span
                  className="activity-tree-open mono"
                  aria-hidden="true"
                  onClick={(e) => {
                    e.stopPropagation();
                    router.push(node.href);
                  }}
                >
                  <span>{t.treeOpen}</span>
                  <ExternalLink size={11} />
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
