"use client";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { markAllNotificationsRead, markNotificationRead, markNotificationsDone } from "@/app/actions/notifications";
import { SeverityMarker, type SeverityLabels } from "@/components/severity-marker";
import { NotificationTitleLink } from "@/components/notification-title-link";
import { Check } from "@/components/icons";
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
  selectedOne: string;
  selectedMany: string;
  rollup: string;
  ungrouped: string;
  unreadPager: string;
  readPager: string;
  pager: { older: string; newer: string; pageLabel: string; ofLabel: string };
  severity: SeverityLabels;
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

export function NotificationsBoard({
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
  const overlayVersion = useSyncExternalStore(subscribeReadOverlay, readOverlayVersion, readOverlayVersion);
  const overlayIds = useMemo(() => {
    void overlayVersion;
    return listReadOverlay();
  }, [overlayVersion]);
  // The overlay is the single source for instant moves.
  const view = useMemo(() => applyReadOverlay(data, overlayIds, pageSize), [data, overlayIds, pageSize]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  // Rows marked Hecho leave at once; the server's answer confirms it.
  const [cleared, setCleared] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    for (const n of data.read.items) for (const id of idsOf(n)) removeReadOverlay(id);
    for (const n of pinned) if (n.readAt) for (const id of idsOf(n)) removeReadOverlay(id);
  }, [data.read.items, pinned]);

  const keep = (items: NotificationListItem[]) => items.filter((n) => !cleared.has(n.id));
  const pinnedRows = keep(pinned);
  const unreadRows = keep(view.unread.items);
  const readRows = status === "done" ? view.read.items : keep(view.read.items);
  const isUnread = (n: NotificationListItem) => !n.readAt && !idsOf(n).some((id) => overlayIds.includes(id));
  // The lane count follows the same overlay as the lists, including pinned
  // rows and every id behind a rolled-up row.
  const counts = {
    ...unreadByLane,
    [lane]: laneUnreadAfterOverlay(unreadByLane[lane], data.unread.total, view.unread.total, pinned, overlayIds),
  };
  const selectedRows = [...pinnedRows, ...unreadRows, ...readRows].filter((n) => selected.has(n.id));

  function markRead(rows: NotificationListItem[], navigating: boolean) {
    for (const row of rows) for (const id of idsOf(row)) addReadOverlay(id);
    void markNotificationRead(form(rows)).then(() => {
      // Navigating away discards the action's revalidation payload (Next 15.5
      // sets needsRefresh and runs one refresh that can beat the write). If
      // the destination is already showing, refresh once after the write so
      // the sidebar badge is not left stale.
      if (navigating && window.location.pathname !== "/app/notifications") {
        router.refresh();
      }
    }).catch(() => {
      for (const row of rows) for (const id of idsOf(row)) removeReadOverlay(id);
    });
  }

  function markDone(rows: NotificationListItem[]) {
    setCleared((was) => new Set([...was, ...rows.map((r) => r.id)]));
    setSelected(new Set());
    void markNotificationsDone(form(rows)).catch(() => {
      setCleared((was) => new Set([...was].filter((id) => !rows.some((r) => r.id === id))));
    });
  }

  function toggle(id: string) {
    setSelected((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  const rowProps = (n: NotificationListItem) => ({
    n,
    lang,
    labels,
    unread: isUnread(n),
    selected: selected.has(n.id),
    onToggle: status === "done" ? undefined : () => toggle(n.id),
    onDone: status === "done" ? undefined : () => markDone([n]),
    onOpenRead: () => markRead([n], true),
  });

  const sectionProps = { query, labels };
  const showUnread = status !== "read" && status !== "done";
  const showRead = status !== "unread";

  return (
    <>
      <nav className="tabs notif-lanes" aria-label={labels.lanesLabel}>
        {(["action", "activity"] as const).map((id) => (
          <Link key={id} href={laneHrefs[id]} className={`tab${lane === id ? " is-on" : ""}`} aria-current={lane === id ? "page" : undefined}>
            {id === "action" ? labels.laneAction : labels.laneActivity}
            {counts[id] > 0 && <span className="sidebar-pill">{counts[id]}</span>}
          </Link>
        ))}
      </nav>
      {counts[lane] > 0 && status !== "done" && (
        <form action={markAllNotificationsRead} className="notif-mark-all">
          <input type="hidden" name="lane" value={lane} />
          <button type="submit" className="btn btn-ghost">{labels.markAllRead}</button>
        </form>
      )}
      {selectedRows.length > 0 && (
        <div className="notif-bulk" role="toolbar" aria-label={labels.done}>
          <span className="mono">{selectedRows.length === 1 ? labels.selectedOne : fill(labels.selectedMany, selectedRows.length)}</span>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              markRead(selectedRows.filter(isUnread), false);
              setSelected(new Set());
            }}
          >
            {labels.markReadSelected}
          </button>
          <button type="button" className="btn btn-ink" onClick={() => markDone(selectedRows)}>
            <Check size={12} />
            {labels.done}
          </button>
        </div>
      )}
      {pinnedRows.length > 0 && (
        <section className="notif-section notif-pinned" aria-labelledby="notif-pinned-heading">
          <h2 id="notif-pinned-heading" className="notif-section-title">{fill(labels.pinnedSection, pinnedRows.length)}</h2>
          {pinnedRows.map((n) => <NotificationRow key={n.id} {...rowProps(n)} />)}
        </section>
      )}
      {showUnread && (
        <Section
          {...sectionProps}
          headingId="notif-unread-heading"
          title={fill(labels.unreadSection, view.unread.total)}
          empty={hasExtraFilters ? labels.noResults : labels.unreadCaughtUp}
          pagerAria={labels.unreadPager}
          section={view.unread}
          pageKey="up"
          otherPage={query.rp}
          otherKey="rp"
        >
          {unreadRows.map((n) => <NotificationRow key={n.id} {...rowProps(n)} />)}
        </Section>
      )}
      {showRead && (
        <Section
          {...sectionProps}
          headingId="notif-read-heading"
          title={fill(status === "done" ? labels.doneSection : labels.readSection, view.read.total)}
          empty={hasExtraFilters ? labels.noResults : status === "done" ? labels.doneEmpty : labels.readEmpty}
          pagerAria={labels.readPager}
          section={view.read}
          pageKey="rp"
          otherPage={query.up}
          otherKey="up"
        >
          {readRows.map((n) => <NotificationRow key={n.id} {...rowProps(n)} />)}
        </Section>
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
  pageKey,
  otherPage,
  otherKey,
  query,
  labels,
  children,
}: {
  headingId: string;
  title: string;
  empty: string;
  pagerAria: string;
  section: NotificationSectionsState["unread"];
  pageKey: "up" | "rp";
  otherPage?: number;
  otherKey: "up" | "rp";
  query: NotificationQuery;
  labels: NotificationsBoardLabels;
  children: React.ReactNode[];
}) {
  function pageHref(page: number) {
    return notificationsHref({
      ...query,
      [pageKey]: page,
      [otherKey]: otherPage,
    });
  }

  return (
    <section className="notif-section" aria-labelledby={headingId}>
      <h2 id={headingId} className="notif-section-title">{title}</h2>
      {children.length === 0 && <p className="text-steel">{empty}</p>}
      {children}
      {section.total > 0 && (
        <nav className="notif-pager" aria-label={pagerAria}>
          {section.hasNewer ? (
            <Link href={pageHref(section.page - 1)} className="btn btn-ghost" style={{ fontSize: "0.82rem", padding: "0.42rem 0.9rem" }}>
              {labels.pager.newer}
            </Link>
          ) : (
            <span style={{ minWidth: 80 }} />
          )}
          <span className="kicker" style={{ color: "var(--steel)" }}>
            {labels.pager.pageLabel} {section.page} {labels.pager.ofLabel} {section.totalPages}
          </span>
          {section.hasOlder ? (
            <Link href={pageHref(section.page + 1)} className="btn btn-ghost" style={{ fontSize: "0.82rem", padding: "0.42rem 0.9rem" }}>
              {labels.pager.older}
            </Link>
          ) : (
            <span style={{ minWidth: 80 }} />
          )}
        </nav>
      )}
    </section>
  );
}

function NotificationRow({
  n,
  unread,
  selected,
  lang,
  labels,
  onToggle,
  onDone,
  onOpenRead,
}: {
  n: NotificationListItem;
  unread: boolean;
  selected: boolean;
  lang: Lang;
  labels: NotificationsBoardLabels;
  onToggle?: () => void;
  onDone?: () => void;
  onOpenRead: () => void;
}) {
  const href = isSafeNotificationLink(n.link) ? n.link! : null;
  const heading = n.rollup
    ? labels.rollup.replace("{place}", n.rollup.block ?? labels.ungrouped).replace("{count}", String(n.rollup.partidas))
    : n.title;
  const body = n.rollup ? n.rollup.project : n.body;
  const titleClass = `notif-title${unread ? " row-link" : ""}`;
  const title = href && unread ? (
    <NotificationTitleLink href={href} className={titleClass} onPrimaryOpen={onOpenRead}>
      {heading}
    </NotificationTitleLink>
  ) : href ? (
    <Link href={href} prefetch={false} className={titleClass}>{heading}</Link>
  ) : (
    <span className={titleClass}>{heading}</span>
  );

  return (
    <div className={`row notif-row${unread ? " is-unread" : " is-read"}`}>
      {onToggle && (
        <label className="notif-select">
          <input type="checkbox" checked={selected} onChange={onToggle} />
          <span className="sr-only">{labels.select.replace("{title}", heading)}</span>
        </label>
      )}
      <div className="notif-row-main">
        <div className="notif-row-head">
          {title}
          <SeverityMarker severity={n.severity} t={labels.severity} />
        </div>
        {body && <p className="text-soft" style={{ margin: "2px 0 0", fontSize: "0.88rem" }}>{body}</p>}
        <p className="text-steel" style={{ margin: "3px 0 0", fontSize: "0.76rem" }}>
          {formatRecordTime(asDate(n.createdAt), lang)}
        </p>
      </div>
      {onDone && (
        <button type="button" className="btn btn-ghost notif-done" aria-label={`${labels.done}: ${heading}`} onClick={onDone}>
          <Check size={12} />
          {labels.done}
        </button>
      )}
    </div>
  );
}
