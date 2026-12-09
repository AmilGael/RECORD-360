"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  markAllNotificationsRead,
  markNotificationRead,
  markNotificationsDone,
} from "@/app/actions/notifications";
import { EmptyState } from "@/components/empty-state";
import { Bell, Check } from "@/components/icons";
import { NotificationTitleLink } from "@/components/notification-title-link";
import { SeverityMarker, type SeverityLabels } from "@/components/severity-marker";
import { SubmitButton } from "@/components/submit-button";
import { useToast } from "@/components/ui/toast";
import { notificationsHref, type NotificationQuery } from "@/lib/notifications/href";
import { isSafeNotificationLink } from "@/lib/notifications/link";
import {
  addReadOverlay,
  listReadOverlay,
  readOverlayVersion,
  removeReadOverlay,
  subscribeReadOverlay,
} from "@/lib/notifications/read-overlay";
import {
  applyReadOverlay,
  emptyPageTarget,
  laneUnreadAfterOverlay,
  type NotificationListItem,
  type NotificationSectionsState,
} from "@/lib/notifications/sections-state";
import { formatRecordTime } from "@/lib/format/datetime";
import type { Lang } from "@/i18n/dictionaries";
import type { Lane } from "@/lib/work/action-rules";

export type NotificationsBoardLabels = {
  lanesLabel: string;
  laneAction: string;
  laneActivity: string;
  markAllRead: string;
  pinnedSection: string;
  unreadSection: string;
  readSection: string;
  doneSection: string;
  unreadCaughtUp: string;
  readEmpty: string;
  doneEmpty: string;
  noResults: string;
  markReadSelected: string;
  done: string;
  select: string;
  selectAll: string;
  clearSelection: string;
  selectedOne: string;
  selectedMany: string;
  rollup: string;
  ungrouped: string;
  unreadPager: string;
  readPager: string;
  pageEmpty: string;
  pageEmptyHint: string;
  goToPage: string;
  pager: { older: string; newer: string; pageLabel: string; ofLabel: string };
  severity: SeverityLabels;
  savedChanges: string;
  actionError: string;
  clearFilters: string;
  goToHome: string;
  emptyHint: string;
};

function fill(template: string, count: number): string {
  return template.replace("{count}", String(count));
}

function asDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

const idsOf = (n: NotificationListItem) => n.ids ?? [n.id];

function form(rows: NotificationListItem[]): FormData {
  const fd = new FormData();
  for (const row of rows) for (const id of idsOf(row)) fd.append("id", id);
  return fd;
}

function SelectAllCheckbox({
  rowIds,
  selected,
  onToggleAll,
  label,
}: {
  rowIds: string[];
  selected: ReadonlySet<string>;
  onToggleAll: (ids: string[], select: boolean) => void;
  label: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const selectedCount = rowIds.filter((id) => selected.has(id)).length;
  const allSelected = rowIds.length > 0 && selectedCount === rowIds.length;
  const someSelected = selectedCount > 0 && !allSelected;

  useEffect(() => {
    if (ref.current) ref.current.indeterminate = someSelected;
  }, [someSelected]);

  if (rowIds.length === 0) return null;

  return (
    <label className="inline-flex items-center gap-2 cursor-pointer mono text-[0.75rem] text-[var(--steel)] hover:text-[var(--ink)] select-none">
      <input
        ref={ref}
        type="checkbox"
        checked={allSelected}
        onChange={() => onToggleAll(rowIds, !allSelected)}
      />
      <span>{label}</span>
    </label>
  );
}

export function NotificationsBoard({
  filters,
  data,
  pinned,
  lane,
  laneHrefs,
  unreadByLane,
  pageSize,
  query,
  status,
  hasExtraFilters,
  lang,
  labels,
}: {
  /** Filter controls rendered immediately below the lane tabs. */
  filters?: ReactNode;
  data: NotificationSectionsState;
  /** Unresolved critical rows, above the lists. */
  pinned: NotificationListItem[];
  lane: Lane;
  laneHrefs: Record<Lane, string>;
  unreadByLane: Record<Lane, number>;
  pageSize: number;
  query: NotificationQuery;
  status: "unread" | "read" | "done" | undefined;
  hasExtraFilters: boolean;
  lang: Lang;
  labels: NotificationsBoardLabels;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const overlayVersion = useSyncExternalStore(
    subscribeReadOverlay,
    readOverlayVersion,
    readOverlayVersion,
  );
  const overlayIds = useMemo(() => {
    void overlayVersion;
    return listReadOverlay();
  }, [overlayVersion]);
  // The overlay is the single source for instant moves.
  const view = useMemo(
    () => applyReadOverlay(data, overlayIds, pageSize),
    [data, overlayIds, pageSize],
  );
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  // Rows marked Hecho leave at once; the server's answer confirms it.
  const [cleared, setCleared] = useState<ReadonlySet<string>>(new Set());
  // Avoid interrupting an outbound navigation triggered by clicking an unread row link.
  const navigatingAwayRef = useRef(false);

  useEffect(() => {
    for (const n of data.read.items) for (const id of idsOf(n)) removeReadOverlay(id);
    for (const n of pinned) if (n.readAt) for (const id of idsOf(n)) removeReadOverlay(id);
  }, [data.read.items, pinned]);

  const keep = (items: NotificationListItem[]) => items.filter((n) => !cleared.has(n.id));
  const pinnedRows = keep(pinned);
  const unreadRows = keep(view.unread.items);
  const readRows = status === "done" ? view.read.items : keep(view.read.items);
  const isUnread = (n: NotificationListItem) =>
    !n.readAt && !idsOf(n).some((id) => overlayIds.includes(id));

  const unreadTotal = Math.max(0, view.unread.total - (view.unread.items.length - unreadRows.length));
  const readTotal =
    status === "done"
      ? view.read.total
      : Math.max(0, view.read.total - (view.read.items.length - readRows.length));
  const showUnread = status !== "read" && status !== "done";
  const showRead = status !== "unread";
  const unreadFallbackPage = showUnread
    ? emptyPageTarget(data.unread.page, unreadTotal, pageSize, unreadRows.length)
    : null;
  const readFallbackPage = showRead
    ? emptyPageTarget(data.read.page, readTotal, pageSize, readRows.length)
    : null;
  const fallbackHref =
    unreadFallbackPage !== null || readFallbackPage !== null
      ? notificationsHref({
          ...query,
          up: unreadFallbackPage ?? query.up,
          rp: readFallbackPage ?? query.rp,
        })
      : null;

  useEffect(() => {
    if (fallbackHref && !navigatingAwayRef.current) {
      router.replace(fallbackHref);
    }
  }, [fallbackHref, router]);

  // The lane count follows the same overlay as the lists, including pinned
  // rows and every id behind a rolled-up row.
  const counts = {
    ...unreadByLane,
    [lane]: laneUnreadAfterOverlay(
      unreadByLane[lane],
      data.unread.total,
      view.unread.total,
      pinned,
      overlayIds,
    ),
  };
  const selectedRows = [...pinnedRows, ...unreadRows, ...readRows].filter((n) =>
    selected.has(n.id),
  );

  function markRead(rows: NotificationListItem[], navigating: boolean) {
    if (rows.length === 0) return;
    if (navigating) navigatingAwayRef.current = true;
    for (const row of rows) for (const id of idsOf(row)) addReadOverlay(id);
    void markNotificationRead(form(rows))
      .then(() => {
        if (navigating && window.location.pathname !== "/app/notifications") {
          router.refresh();
        } else if (!navigating) {
          toast({ message: labels.savedChanges, variant: "success" });
        }
      })
      .catch(() => {
        for (const row of rows) for (const id of idsOf(row)) removeReadOverlay(id);
        toast({ message: labels.actionError, variant: "error" });
      });
  }

  function markDone(rows: NotificationListItem[]) {
    if (rows.length === 0) return;
    setCleared((was) => new Set([...was, ...rows.map((r) => r.id)]));
    setSelected(new Set());
    void markNotificationsDone(form(rows))
      .then(() => {
        toast({ message: labels.savedChanges, variant: "success" });
      })
      .catch(() => {
        setCleared((was) => new Set([...was].filter((id) => !rows.some((r) => r.id === id))));
        toast({ message: labels.actionError, variant: "error" });
      });
  }

  async function handleMarkAllRead(formData: FormData) {
    const unreadVisible = [...pinnedRows, ...unreadRows].filter(isUnread);
    for (const row of unreadVisible) for (const id of idsOf(row)) addReadOverlay(id);
    try {
      await markAllNotificationsRead(formData);
      toast({ message: labels.savedChanges, variant: "success" });
    } catch {
      for (const row of unreadVisible) for (const id of idsOf(row)) removeReadOverlay(id);
      toast({ message: labels.actionError, variant: "error" });
    }
  }

  function toggle(id: string) {
    setSelected((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  function toggleMany(ids: string[], select: boolean) {
    setSelected((was) => {
      const next = new Set(was);
      for (const id of ids) {
        if (select) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  const rowProps = (n: NotificationListItem, isPinned = false) => ({
    n,
    lang,
    labels,
    unread: isUnread(n),
    isPinned,
    selected: selected.has(n.id),
    onToggle: status === "done" ? undefined : () => toggle(n.id),
    onDone: status === "done" ? undefined : () => markDone([n]),
    onOpenRead: () => markRead([n], true),
  });

  const sectionProps = { query, labels, hasExtraFilters };
  const laneCompletelyEmpty =
    pinnedRows.length === 0 &&
    (!showUnread || (unreadRows.length === 0 && unreadTotal === 0)) &&
    (!showRead || (readRows.length === 0 && readTotal === 0));

  return (
    <>
      <nav className="tabs notif-lanes mb-4" aria-label={labels.lanesLabel}>
        {(["action", "activity"] as const).map((id) => (
          <Link
            key={id}
            href={laneHrefs[id]}
            className={`tab${lane === id ? " is-on" : ""}`}
            aria-current={lane === id ? "page" : undefined}
          >
            <span>{id === "action" ? labels.laneAction : labels.laneActivity}</span>
            {counts[id] > 0 && <span className="sidebar-pill">{counts[id]}</span>}
          </Link>
        ))}
      </nav>

      {filters}

      {counts[lane] > 0 && status !== "done" && (
        <form action={handleMarkAllRead} className="notif-mark-all flex justify-end mb-3">
          <input type="hidden" name="lane" value={lane} />
          <SubmitButton className="btn btn-ghost btn-sm">{labels.markAllRead}</SubmitButton>
        </form>
      )}

      {selectedRows.length > 0 && (
        <div className="notif-bulk" role="toolbar" aria-label={labels.done}>
          <span className="mono text-[0.75rem] font-semibold">
            {selectedRows.length === 1
              ? labels.selectedOne
              : fill(labels.selectedMany, selectedRows.length)}
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              markRead(selectedRows.filter(isUnread), false);
              setSelected(new Set());
            }}
          >
            {labels.markReadSelected}
          </button>
          <button
            type="button"
            className="btn btn-ink btn-sm"
            onClick={() => markDone(selectedRows)}
          >
            <Check size={13} />
            <span>{labels.done}</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm ml-auto"
            onClick={() => setSelected(new Set())}
          >
            {labels.clearSelection}
          </button>
        </div>
      )}

      {laneCompletelyEmpty ? (
        <EmptyState
          icon={<Bell size={18} />}
          title={
            hasExtraFilters
              ? labels.noResults
              : status === "done"
                ? labels.doneEmpty
                : status === "read"
                  ? labels.readEmpty
                  : labels.unreadCaughtUp
          }
          hint={labels.emptyHint}
          action={
            hasExtraFilters
              ? { href: notificationsHref({ lane: query.lane }), label: labels.clearFilters }
              : { href: "/app", label: labels.goToHome }
          }
        />
      ) : (
        <>
          {pinnedRows.length > 0 && (
            <section
              className="notif-section notif-pinned mb-6"
              aria-labelledby="notif-pinned-heading"
            >
              <div className="notif-section-bar">
                <h2 id="notif-pinned-heading" className="notif-section-title m-0">
                  {fill(labels.pinnedSection, pinnedRows.length)}
                </h2>
                {status !== "done" && (
                  <SelectAllCheckbox
                    rowIds={pinnedRows.map((n) => n.id)}
                    selected={selected}
                    onToggleAll={toggleMany}
                    label={labels.selectAll}
                  />
                )}
              </div>
              <div className="inbox-list">
                {pinnedRows.map((n) => (
                  <NotificationRow key={n.id} {...rowProps(n, true)} />
                ))}
              </div>
            </section>
          )}

          {showUnread && (
            <Section
              {...sectionProps}
              headingId="notif-unread-heading"
              title={fill(labels.unreadSection, unreadTotal)}
              empty={hasExtraFilters ? labels.noResults : labels.unreadCaughtUp}
              pagerAria={labels.unreadPager}
              section={view.unread}
              fallbackPage={unreadFallbackPage}
              pageKey="up"
              otherPage={query.rp}
              otherKey="rp"
              selectAllNode={
                <SelectAllCheckbox
                  rowIds={unreadRows.map((n) => n.id)}
                  selected={selected}
                  onToggleAll={toggleMany}
                  label={labels.selectAll}
                />
              }
            >
              {unreadRows.map((n) => (
                <NotificationRow key={n.id} {...rowProps(n)} />
              ))}
            </Section>
          )}

          {showRead && (
            <Section
              {...sectionProps}
              headingId="notif-read-heading"
              title={fill(
                status === "done" ? labels.doneSection : labels.readSection,
                readTotal,
              )}
              empty={
                hasExtraFilters
                  ? labels.noResults
                  : status === "done"
                    ? labels.doneEmpty
                    : labels.readEmpty
              }
              pagerAria={labels.readPager}
              section={view.read}
              fallbackPage={readFallbackPage}
              pageKey="rp"
              otherPage={query.up}
              otherKey="up"
              selectAllNode={
                status !== "done" ? (
                  <SelectAllCheckbox
                    rowIds={readRows.map((n) => n.id)}
                    selected={selected}
                    onToggleAll={toggleMany}
                    label={labels.selectAll}
                  />
                ) : null
              }
            >
              {readRows.map((n) => (
                <NotificationRow key={n.id} {...rowProps(n)} />
              ))}
            </Section>
          )}
        </>
      )}
    </>
  );
}

function Section({
  headingId,
  title,
  empty,
  pagerAria,
  section,
  fallbackPage,
  pageKey,
  otherPage,
  otherKey,
  query,
  labels,
  hasExtraFilters,
  selectAllNode,
  children,
}: {
  headingId: string;
  title: string;
  empty: string;
  pagerAria: string;
  section: NotificationSectionsState["unread"];
  fallbackPage: number | null;
  pageKey: "up" | "rp";
  otherPage?: number;
  otherKey: "up" | "rp";
  query: NotificationQuery;
  labels: NotificationsBoardLabels;
  hasExtraFilters: boolean;
  selectAllNode?: ReactNode;
  children: ReactNode[];
}) {
  function pageHref(page: number) {
    return notificationsHref({
      ...query,
      [pageKey]: page,
      [otherKey]: otherPage,
    });
  }

  return (
    <section className="notif-section mb-6" aria-labelledby={headingId}>
      <div className="notif-section-bar">
        <h2 id={headingId} className="notif-section-title m-0">
          {title}
        </h2>
        {selectAllNode}
      </div>

      {children.length === 0 ? (
        <EmptyState
          icon={<Bell size={18} />}
          title={fallbackPage !== null ? labels.pageEmpty : empty}
          hint={fallbackPage !== null ? labels.pageEmptyHint : labels.emptyHint}
          action={
            fallbackPage !== null
              ? {
                  href: pageHref(fallbackPage),
                  label: labels.goToPage.replace("{page}", String(fallbackPage)),
                }
              : hasExtraFilters
                ? { href: notificationsHref({ lane: query.lane }), label: labels.clearFilters }
                : { href: "/app", label: labels.goToHome }
          }
        />
      ) : (
        <div className="inbox-list">{children}</div>
      )}

      {section.total > 0 && (
        <nav className="notif-pager" aria-label={pagerAria}>
          {section.hasNewer ? (
            <Link href={pageHref(section.page - 1)} className="btn btn-ghost btn-sm">
              {labels.pager.newer}
            </Link>
          ) : (
            <span className="notif-pager-spacer" />
          )}
          <span className="kicker text-steel">
            {labels.pager.pageLabel} {section.page} {labels.pager.ofLabel} {section.totalPages}
          </span>
          {section.hasOlder ? (
            <Link href={pageHref(section.page + 1)} className="btn btn-ghost btn-sm">
              {labels.pager.older}
            </Link>
          ) : (
            <span className="notif-pager-spacer" />
          )}
        </nav>
      )}
    </section>
  );
}

function NotificationRow({
  n,
  unread,
  isPinned,
  selected,
  lang,
  labels,
  onToggle,
  onDone,
  onOpenRead,
}: {
  n: NotificationListItem;
  unread: boolean;
  isPinned: boolean;
  selected: boolean;
  lang: Lang;
  labels: NotificationsBoardLabels;
  onToggle?: () => void;
  onDone?: () => void;
  onOpenRead: () => void;
}) {
  const href = isSafeNotificationLink(n.link) ? n.link! : null;
  const heading = n.rollup
    ? labels.rollup
        .replace("{place}", n.rollup.block ?? labels.ungrouped)
        .replace("{count}", String(n.rollup.partidas))
    : n.title;
  const body = n.rollup ? n.rollup.project : n.body;
  const titleClass = `notif-title${unread ? " row-link" : ""}`;
  const title =
    href && unread ? (
      <NotificationTitleLink href={href} className={titleClass} onPrimaryOpen={onOpenRead}>
        {heading}
      </NotificationTitleLink>
    ) : href ? (
      <Link href={href} prefetch={false} className={titleClass}>
        {heading}
      </Link>
    ) : (
      <span className={titleClass}>{heading}</span>
    );

  const rowClass = `inbox-row notif-row${unread ? " is-unread" : " is-read"}${
    isPinned ? " is-pinned" : ""
  }`;

  return (
    <div className={rowClass}>
      {onToggle && (
        <label className="notif-select">
          <input type="checkbox" checked={selected} onChange={onToggle} />
          <span className="sr-only">{labels.select.replace("{title}", heading)}</span>
        </label>
      )}
      <div className="inbox-row-main">
        <div className="inbox-row-head">
          {title}
          <SeverityMarker severity={n.severity} t={labels.severity} />
        </div>
        {body && <p className="text-soft m-0 text-[0.86rem] leading-snug">{body}</p>}
        <div className="inbox-row-meta">{formatRecordTime(asDate(n.createdAt), lang)}</div>
      </div>
      {onDone && (
        <div className="inbox-row-actions">
          <button
            type="button"
            className="btn btn-ghost notif-done"
            aria-label={`${labels.done}: ${heading}`}
            onClick={onDone}
          >
            <Check size={12} />
            <span>{labels.done}</span>
          </button>
        </div>
      )}
    </div>
  );
}
