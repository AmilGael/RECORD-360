import Link from "next/link";
import type { Role } from "@prisma/client";
import type { Dict, Lang } from "@/i18n/dictionaries";
import { markAllSitesSeen } from "@/app/actions/activity";
import { EmptyState } from "@/components/empty-state";
import { FiltersSheet } from "@/components/filters-sheet";
import { HomeTabs } from "@/components/home-tabs";
import {
  Activity,
  Check,
  ChevronRight,
  ClipboardPlus,
  Clock,
  FileText,
  Filter,
  Folder,
  Layers,
  Pencil,
  ShieldCheck,
  Users,
} from "@/components/icons";
import { AutoSubmitSelect } from "@/components/pending-filters";
import { SeverityMarker } from "@/components/severity-marker";
import { SubmitButton } from "@/components/submit-button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  collapseConsecutiveMovements,
  groupTimelineEntriesByDay,
  partitionSitesByActivity,
  TIMELINE_INITIAL_LIMIT,
  TIMELINE_LIMIT_STEP,
} from "@/lib/activity/aggregate";
import {
  ACTIVITY_KINDS,
  ACTIVITY_WINDOWS,
  DEFAULT_ACTIVITY_WINDOW,
  type ActivityDashboardData,
  type ActivityFilters,
  type ActivityKind,
  type ActivityMovement,
  type ActivitySheetKind,
  type ActivityTimelineGroup,
  type ActivityWindowDays,
  type KindCountMap,
} from "@/lib/activity/types";
import { formatCalendarDay, formatTimestamp } from "@/lib/format/datetime";
import { roleLabel } from "@/lib/format/role";
import { zonedDate } from "@/lib/time/zone";

const DAY_MS = 86_400_000;

function roleAvatarClass(role: Role | null): string {
  if (role === "ADMIN" || role === "SUPERADMIN") return "role-admin";
  if (role === "MANAGER") return "role-manager";
  if (role === "SUPERVISOR") return "role-supervisor";
  return "role-resident";
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "R";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function kindIcon(kind: ActivityKind) {
  switch (kind) {
    case "registro":
      return <Pencil size={14} />;
    case "solicitud":
      return <ClipboardPlus size={14} />;
    case "documento":
      return <Folder size={14} />;
    case "informe":
      return <FileText size={14} />;
    case "firma":
      return <ShieldCheck size={14} />;
    case "estructura":
      return <Layers size={14} />;
  }
}

function activityHref(params: {
  windowDays?: ActivityWindowDays;
  projectId?: string;
  actorId?: string;
  kind?: ActivityKind;
  onlyUnread?: boolean;
  limit?: number;
  hash?: string;
}): string {
  const qs = new URLSearchParams();
  if (params.windowDays && params.windowDays !== DEFAULT_ACTIVITY_WINDOW) {
    qs.set("window", `${params.windowDays}d`);
  }
  if (params.projectId) qs.set("projectId", params.projectId);
  if (params.actorId) qs.set("actorId", params.actorId);
  if (params.kind) qs.set("kind", params.kind);
  if (params.onlyUnread) qs.set("status", "unread");
  if (params.limit && params.limit > TIMELINE_INITIAL_LIMIT) {
    qs.set("limit", String(params.limit));
  }
  const s = qs.toString();
  const base = s ? `/app?${s}` : "/app";
  return params.hash ? `${base}#${params.hash}` : base;
}

function nonZeroBreakdown(byKind: KindCountMap, shortLabels: Record<ActivityKind, string>): string[] {
  const parts: string[] = [];
  for (const k of ACTIVITY_KINDS) {
    const count = byKind[k];
    if (count > 0) parts.push(shortLabels[k].replace("{count}", String(count)));
  }
  return parts;
}

function movementTitleText(m: ActivityMovement, A: Dict["activity"]): string {
  if (m.title) return m.title;
  if (m.kind === "documento") return A.untitledDoc;
  return A.noTextFallback;
}

function groupedSummaryText(group: ActivityTimelineGroup, A: Dict["activity"]): string {
  if (group.actorName) {
    return A.groupedWithActor[group.eventType]
      .replace("{actor}", group.actorName)
      .replace("{count}", String(group.count));
  }
  return A.groupedNoActor[group.eventType].replace("{count}", String(group.count));
}

function dayHeading(dayKey: string, now: Date, lang: Lang, A: Dict["activity"]): string {
  const today = zonedDate(now);
  if (dayKey === today) return A.dayToday;
  const yesterday = zonedDate(new Date(now.getTime() - DAY_MS));
  if (dayKey === yesterday) return A.dayYesterday;
  return formatCalendarDay(dayKey, lang);
}

export function ActivityDashboard({
  data,
  filters,
  initialSheet,
  timelineLimit,
  lang,
  t,
}: {
  data: ActivityDashboardData;
  filters: ActivityFilters;
  initialSheet?: ActivitySheetKind;
  timelineLimit: number;
  lang: Lang;
  t: Dict;
}) {
  void initialSheet;
  const A = t.activity;
  const hasFilters = Boolean(filters.projectId || filters.actorId || filters.kind || filters.onlyUnread);

  const windowSegments = ACTIVITY_WINDOWS.map((days) => ({
    value: String(days),
    label: A.windowDays.replace("{days}", String(days)),
    href: activityHref({
      windowDays: days,
      projectId: filters.projectId,
      actorId: filters.actorId,
      kind: filters.kind,
      onlyUnread: filters.onlyUnread,
    }),
  }));

  const statusPillText =
    data.summary.unread === 0
      ? A.caughtUp
      : data.summary.unread === 1
        ? A.unreadCountOne
        : A.unreadCountMany.replace("{count}", String(data.summary.unread));

  const { active: activeSites, quiet: quietSites } = partitionSitesByActivity(data.sites);
  const collapsedTimeline = collapseConsecutiveMovements(data.timeline);
  const visibleEntries = collapsedTimeline.slice(0, timelineLimit);
  const hasMore = collapsedTimeline.length > visibleEntries.length;
  const nextLimit = timelineLimit + TIMELINE_LIMIT_STEP;
  const dayGroups = groupTimelineEntriesByDay(visibleEntries);

  const maxParticipantCount = Math.max(...data.participants.map((p) => p.totalCount), 1);

  const summaryTiles = [
    {
      key: "unread",
      label: A.summaryUnread,
      value: data.summary.unread,
      sub: A.summaryInWindow.replace("{count}", String(data.summary.total)),
      icon: <Activity size={15} />,
      accent: data.summary.unread > 0,
      href:
        data.summary.unread > 0
          ? activityHref({ windowDays: data.windowDays, onlyUnread: true, hash: "cronologia" })
          : null,
    },
    {
      key: "registro",
      label: A.summaryEntries,
      value: data.summary.byKind.registro,
      sub:
        data.summary.unreadByKind.registro > 0
          ? A.summaryUnreadSub.replace("{count}", String(data.summary.unreadByKind.registro))
          : null,
      icon: <Pencil size={15} />,
      accent: false,
      href: activityHref({ windowDays: data.windowDays, kind: "registro", hash: "cronologia" }),
    },
    {
      key: "solicitud",
      label: A.summaryRequests,
      value: data.summary.byKind.solicitud,
      sub:
        data.summary.unreadByKind.solicitud > 0
          ? A.summaryUnreadSub.replace("{count}", String(data.summary.unreadByKind.solicitud))
          : null,
      icon: <ClipboardPlus size={15} />,
      accent: false,
      href: activityHref({ windowDays: data.windowDays, kind: "solicitud", hash: "cronologia" }),
    },
    {
      key: "documento",
      label: A.summaryDocs,
      value: data.summary.byKind.documento,
      sub:
        data.summary.unreadByKind.documento > 0
          ? A.summaryUnreadSub.replace("{count}", String(data.summary.unreadByKind.documento))
          : null,
      icon: <Folder size={15} />,
      accent: false,
      href: activityHref({ windowDays: data.windowDays, kind: "documento", hash: "cronologia" }),
    },
    {
      key: "sealsReports",
      label: A.summarySealsReports,
      value: data.summary.byKind.firma + data.summary.byKind.informe,
      sub:
        data.summary.unreadByKind.firma + data.summary.unreadByKind.informe > 0
          ? A.summaryUnreadSub.replace(
              "{count}",
              String(data.summary.unreadByKind.firma + data.summary.unreadByKind.informe),
            )
          : null,
      icon: <ShieldCheck size={15} />,
      accent: false,
      href:
        data.summary.byKind.firma >= data.summary.byKind.informe
          ? activityHref({ windowDays: data.windowDays, kind: "firma", hash: "cronologia" })
          : activityHref({ windowDays: data.windowDays, kind: "informe", hash: "cronologia" }),
    },
  ];

  return (
    <div className="reveal">
      <header className="page-head">
        <div className="page-head-copy">
          <div className="kicker">{A.kicker}</div>
          <div className="page-head-title">
            <h1 className="h-xl">{A.title}</h1>
            <span
              className={`page-count-pill${data.summary.unread > 0 ? " is-unread" : ""}`}
            >
              {statusPillText}
            </span>
          </div>
        </div>
        <div className="page-head-actions">
          <SegmentedControl
            items={windowSegments}
            value={String(data.windowDays)}
            ariaLabel={A.windowLabel}
          />
          {data.summary.unread > 0 && (
            <form action={markAllSitesSeen}>
              <SubmitButton className="btn btn-ghost btn-sm">
                <Check size={14} />
                <span>{A.markAllSeen}</span>
              </SubmitButton>
            </form>
          )}
        </div>
      </header>

      <HomeTabs
        ariaLabel={A.tabsLabel}
        labels={{ activity: A.tabActivity, sites: A.tabSites }}
        unreadCount={data.summary.unread}
        sitesCount={data.totalSites}
      />

      {data.totalSites === 0 ? (
        <div className="mt-5">
          <EmptyState
            icon={<Folder size={18} />}
            title={A.emptyNoSitesTitle}
            hint={A.emptyNoSitesHint}
            action={{ href: "/app/obras", label: A.emptyNoSitesAction }}
          />
        </div>
      ) : (
        <div className="activity-stack">
          {/* 1. Summary strip */}
          <section className="activity-summary-grid" aria-label={A.kicker}>
            {summaryTiles.map((tile) => {
              const inner = (
                <>
                  <div className="activity-stat-head">
                    <span className="activity-stat-label">{tile.label}</span>
                    <span className="activity-stat-icon" aria-hidden="true">
                      {tile.icon}
                    </span>
                  </div>
                  <div className="activity-stat-value tabular">{tile.value}</div>
                  {tile.sub && <div className="activity-stat-sub mono">{tile.sub}</div>}
                </>
              );
              return tile.href ? (
                <Link
                  key={tile.key}
                  href={tile.href}
                  className={`activity-stat-card${tile.accent ? " is-accent" : ""}`}
                >
                  {inner}
                </Link>
              ) : (
                <div
                  key={tile.key}
                  className={`activity-stat-card${tile.accent ? " is-accent" : ""}`}
                >
                  {inner}
                </div>
              );
            })}
          </section>

          {/* 2. Overview grid: By site + By participant */}
          <div className="activity-overview-grid">
            <section className="activity-panel" aria-labelledby="activity-sites-heading">
              <div className="activity-panel-head">
                <div>
                  <h2 id="activity-sites-heading" className="h-md m-0">
                    {A.sectionSites}
                  </h2>
                  <p className="activity-panel-hint">{A.sectionSitesHint}</p>
                </div>
                <Link href="/app/obras" className="btn btn-ghost btn-sm">
                  {A.viewAllSites}
                </Link>
              </div>

              {activeSites.length > 0 && (
                <div className="activity-sites-grid">
                  {activeSites.map((site) => {
                    const breakdown = nonZeroBreakdown(site.byKind, A.kindShort);
                    const unreadLabel =
                      site.unreadCount === 0
                        ? A.siteUpToDate
                        : site.unreadCount === 1
                          ? A.siteUnreadOne
                          : A.siteUnreadMany.replace("{count}", String(site.unreadCount));
                    const visitedLabel = site.seenAt
                      ? A.siteSeenAgo.replace("{when}", formatTimestamp(site.seenAt, lang, data.now))
                      : A.siteNeverVisited;
                    const isFiltered = filters.projectId === site.projectId;
                    return (
                      <article
                        key={site.projectId}
                        className={`activity-site-card${site.unreadCount > 0 ? " is-unread" : ""}${isFiltered ? " is-selected" : ""}`}
                      >
                        <div className="activity-site-top">
                          <Link
                            href={`/app/projects/${site.projectId}`}
                            className="activity-site-name"
                          >
                            {site.projectName}
                          </Link>
                          <span
                            className={`activity-unread-pill${site.unreadCount > 0 ? " is-unread" : ""}`}
                          >
                            {unreadLabel}
                          </span>
                        </div>

                        <div className="activity-site-seen mono">
                          <Clock size={12} />
                          <span>{visitedLabel}</span>
                        </div>

                        {breakdown.length > 0 && (
                          <div className="activity-site-breakdown mono">
                            {breakdown.map((chunk) => (
                              <span key={chunk} className="activity-mini-chip">
                                {chunk}
                              </span>
                            ))}
                          </div>
                        )}

                        {site.lastMovement && (
                          <div className="activity-site-last">
                            <span className="activity-site-last-event">
                              {site.lastMovement.actorName ? `${site.lastMovement.actorName}: ` : ""}
                              {A.events[site.lastMovement.eventType]}
                            </span>
                            <span className="activity-site-last-time mono">
                              {formatTimestamp(site.lastMovement.occurredAt, lang, data.now)}
                            </span>
                          </div>
                        )}

                        <div className="activity-site-foot">
                          <Link
                            href={activityHref({
                              windowDays: data.windowDays,
                              projectId: isFiltered ? undefined : site.projectId,
                              actorId: filters.actorId,
                              kind: filters.kind,
                              onlyUnread: filters.onlyUnread,
                              hash: "cronologia",
                            })}
                            className="activity-inline-link"
                          >
                            <Filter size={12} />
                            <span>{isFiltered ? A.filterClear : A.siteFilterAction}</span>
                          </Link>
                          <Link
                            href={`/app/projects/${site.projectId}`}
                            className="activity-inline-link is-primary"
                          >
                            <span>{A.siteOpenAction}</span>
                          </Link>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {quietSites.length > 0 && (
                <details className="activity-quiet-sites">
                  <summary className="activity-quiet-summary">
                    <span className="activity-quiet-summary-main">
                      <ChevronRight size={14} className="activity-quiet-chevron" />
                      <span>
                        {quietSites.length === 1
                          ? A.quietSitesOne
                          : A.quietSitesMany.replace("{count}", String(quietSites.length))}
                      </span>
                    </span>
                    <span className="activity-quiet-toggle mono">{A.quietSitesShow}</span>
                  </summary>
                  <div className="activity-quiet-list">
                    {quietSites.map((site) => (
                      <Link
                        key={site.projectId}
                        href={`/app/projects/${site.projectId}`}
                        className="activity-quiet-link"
                      >
                        {site.projectName}
                      </Link>
                    ))}
                  </div>
                </details>
              )}
            </section>

            <section className="activity-panel" aria-labelledby="activity-participants-heading">
              <div className="activity-panel-head">
                <div>
                  <h2 id="activity-participants-heading" className="h-md m-0">
                    {A.sectionParticipants}
                  </h2>
                  <p className="activity-panel-hint">{A.sectionParticipantsHint}</p>
                </div>
                <span className="page-count-pill">{data.participants.length}</span>
              </div>

              {data.participants.length === 0 ? (
                <p className="activity-panel-empty">
                  <Users size={15} />
                  <span>{A.participantEmpty}</span>
                </p>
              ) : (
                <ul className="activity-participant-list">
                  {data.participants.slice(0, 12).map((p) => {
                    const isSelected = filters.actorId === p.actorId;
                    const breakdown = nonZeroBreakdown(p.byKind, A.kindShort).slice(0, 3);
                    const sitesText =
                      p.siteCount === 1
                        ? A.participantSitesOne
                        : A.participantSitesMany.replace("{count}", String(p.siteCount));
                    return (
                      <li key={p.actorId}>
                        <Link
                          href={activityHref({
                            windowDays: data.windowDays,
                            projectId: filters.projectId,
                            actorId: isSelected ? undefined : p.actorId,
                            kind: filters.kind,
                            onlyUnread: filters.onlyUnread,
                            hash: "cronologia",
                          })}
                          className={`activity-participant-row${isSelected ? " is-selected" : ""}`}
                          aria-current={isSelected ? "true" : undefined}
                        >
                          <span
                            className={`avatar is-sm ${roleAvatarClass(p.role)}`}
                            aria-hidden="true"
                          >
                            {initialsOf(p.name)}
                          </span>
                          <div className="activity-participant-main">
                            <div className="activity-participant-head">
                              <span className="activity-participant-name">{p.name}</span>
                              {p.role && (
                                <span className="activity-participant-role mono">
                                  {roleLabel(p.role, lang)}
                                </span>
                              )}
                              <span className="activity-participant-count mono tabular">
                                {p.totalCount}
                              </span>
                            </div>
                            <span className="activity-participant-track" aria-hidden="true">
                              <i style={{ width: `${(p.totalCount / maxParticipantCount) * 100}%` }} />
                            </span>
                            <div className="activity-participant-meta mono">
                              <span>{sitesText}</span>
                              {breakdown.length > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{breakdown.join(" · ")}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          {/* 3. Chronological Timeline */}
          <section
            id="cronologia"
            className="activity-timeline-section"
            aria-labelledby="activity-timeline-heading"
          >
            <div className="activity-panel-head">
              <div>
                <h2 id="activity-timeline-heading" className="h-md m-0">
                  {A.sectionTimeline}
                </h2>
                <p className="activity-panel-hint">{A.sectionTimelineHint}</p>
              </div>
              <span className="page-count-pill">{data.filteredTotal}</span>
            </div>

            <FiltersSheet title={A.filterSheetTitle}>
              <form action="/app" className="filter-bar">
                {data.windowDays !== DEFAULT_ACTIVITY_WINDOW && (
                  <input type="hidden" name="window" value={`${data.windowDays}d`} />
                )}

                <div className="filter-field">
                  <span className="form-label">{A.filterSiteLabel}</span>
                  <AutoSubmitSelect
                    key={`site-${filters.projectId ?? ""}`}
                    name="projectId"
                    defaultValue={filters.projectId ?? ""}
                    ariaLabel={A.filterSiteLabel}
                    searchable={data.accessibleProjects.length > 6}
                    searchPlaceholder={t.dash.search}
                    emptyText={t.ui.noResults}
                    options={[
                      { value: "", label: A.filterSiteAll },
                      ...data.accessibleProjects.map((p) => ({ value: p.id, label: p.name })),
                    ]}
                  />
                </div>

                <div className="filter-field">
                  <span className="form-label">{A.filterActorLabel}</span>
                  <AutoSubmitSelect
                    key={`actor-${filters.actorId ?? ""}`}
                    name="actorId"
                    defaultValue={filters.actorId ?? ""}
                    ariaLabel={A.filterActorLabel}
                    searchable={data.actors.length > 6}
                    searchPlaceholder={t.ui.searchTeamPlaceholder}
                    emptyText={t.ui.noResults}
                    options={[
                      { value: "", label: A.filterActorAll },
                      ...data.actors.map((a) => ({ value: a.id, label: a.name })),
                    ]}
                  />
                </div>

                <div className="filter-field">
                  <span className="form-label">{A.filterKindLabel}</span>
                  <AutoSubmitSelect
                    key={`kind-${filters.kind ?? ""}`}
                    name="kind"
                    defaultValue={filters.kind ?? ""}
                    ariaLabel={A.filterKindLabel}
                    options={[
                      { value: "", label: A.filterKindAll },
                      ...ACTIVITY_KINDS.map((k) => ({ value: k, label: A.kinds[k] })),
                    ]}
                  />
                </div>

                <div className="filter-field">
                  <span className="form-label">{A.filterStatusLabel}</span>
                  <AutoSubmitSelect
                    key={`status-${filters.onlyUnread ? "unread" : ""}`}
                    name="status"
                    defaultValue={filters.onlyUnread ? "unread" : ""}
                    ariaLabel={A.filterStatusLabel}
                    options={[
                      { value: "", label: A.filterStatusAll },
                      { value: "unread", label: A.filterStatusUnread },
                    ]}
                  />
                </div>

                <div className="filter-actions">
                  <button type="submit" className="btn btn-ink btn-sm">
                    <Filter size={13} />
                    <span>{t.pendingWork.apply}</span>
                  </button>
                  {hasFilters && (
                    <Link
                      href={activityHref({ windowDays: data.windowDays, hash: "cronologia" })}
                      className="btn btn-ghost btn-sm"
                    >
                      {A.filterClear}
                    </Link>
                  )}
                </div>
              </form>
            </FiltersSheet>

            {data.filteredTotal === 0 ? (
              hasFilters ? (
                <EmptyState
                  icon={<Filter size={18} />}
                  title={A.emptyFilteredTitle}
                  hint={A.emptyFilteredHint}
                  action={{
                    href: activityHref({ windowDays: data.windowDays, hash: "cronologia" }),
                    label: A.filterClear,
                  }}
                />
              ) : (
                <EmptyState
                  icon={<Activity size={18} />}
                  title={A.emptyWindowTitle.replace("{days}", String(data.windowDays))}
                  hint={A.emptyWindowHint}
                  action={
                    data.windowDays < 30
                      ? { href: activityHref({ windowDays: 30 }), label: A.emptyWindowWiden }
                      : { href: "/app/obras", label: A.viewAllSites }
                  }
                />
              )
            ) : (
              <>
                <div className="activity-day-groups">
                  {dayGroups.map((group) => (
                    <div key={group.dayKey} className="activity-day-group">
                      <h3 className="activity-day-heading mono">
                        {dayHeading(group.dayKey, data.now, lang, A)}
                      </h3>
                      <div className="inbox-list">
                        {group.entries.map((entry) => {
                          if (entry.type === "group") {
                            return (
                              <article
                                key={entry.id}
                                className={`activity-row is-grouped${entry.unread ? " is-unread" : ""}`}
                              >
                                <span
                                  className={`activity-row-icon is-${entry.kind}`}
                                  aria-hidden="true"
                                >
                                  {kindIcon(entry.kind)}
                                </span>
                                <div className="activity-row-main">
                                  <div className="activity-row-head">
                                    <span className={`activity-event-tag is-${entry.kind}`}>
                                      {A.events[entry.eventType]}
                                    </span>
                                    <span className="activity-group-count mono tabular">
                                      ×{entry.count}
                                    </span>
                                    {entry.unread && (
                                      <span className="activity-unread-tag">{A.unreadBadge}</span>
                                    )}
                                  </div>

                                  <div className="activity-row-title-line">
                                    <Link href={entry.href} className="activity-row-link">
                                      {groupedSummaryText(entry, A)}
                                    </Link>
                                  </div>

                                  <div className="activity-row-meta mono">
                                    <Link
                                      href={`/app/projects/${entry.projectId}`}
                                      className="activity-row-site"
                                    >
                                      {entry.projectName}
                                    </Link>
                                    <span className="nowrap">
                                      {formatTimestamp(entry.occurredAt, lang, data.now)}
                                    </span>
                                  </div>

                                  <details className="activity-group-details">
                                    <summary className="activity-group-summary mono">
                                      <ChevronRight size={12} className="activity-group-chevron" />
                                      <span>
                                        {A.groupExpand.replace("{count}", String(entry.count))}
                                      </span>
                                    </summary>
                                    <ul className="activity-group-items">
                                      {entry.items.map((item) => (
                                        <li key={item.id} className="activity-group-item">
                                          <Link href={item.href} className="activity-group-item-link">
                                            {movementTitleText(item, A)}
                                          </Link>
                                          {item.subtitle && (
                                            <span className="activity-row-subtitle mono">
                                              {item.subtitle}
                                            </span>
                                          )}
                                          <span className="activity-group-item-time mono nowrap">
                                            {formatTimestamp(item.occurredAt, lang, data.now)}
                                          </span>
                                        </li>
                                      ))}
                                    </ul>
                                  </details>
                                </div>
                              </article>
                            );
                          }

                          const m = entry.movement;
                          const catLabel = m.meta?.category
                            ? t.composer.categories[m.meta.category]
                            : null;
                          const docKindLabel = m.meta?.documentKind
                            ? A.docKinds[m.meta.documentKind]
                            : null;
                          const attCount = m.meta?.attachmentCount ?? 0;
                          const attLabel =
                            attCount === 1
                              ? t.ui.attachmentCountOne
                              : attCount > 1
                                ? t.ui.attachmentsCount.replace("{n}", String(attCount))
                                : null;
                          return (
                            <article
                              key={m.id}
                              className={`activity-row${m.unread ? " is-unread" : ""}`}
                            >
                              <span
                                className={`activity-row-icon is-${m.kind}`}
                                aria-hidden="true"
                              >
                                {kindIcon(m.kind)}
                              </span>
                              <div className="activity-row-main">
                                <div className="activity-row-head">
                                  <span className={`activity-event-tag is-${m.kind}`}>
                                    {A.events[m.eventType]}
                                  </span>
                                  {m.meta?.severity && m.eventType.endsWith(".opened") && (
                                    <SeverityMarker
                                      severity={m.meta.severity}
                                      t={t.severity}
                                    />
                                  )}
                                  {catLabel && (
                                    <span className="activity-meta-chip mono">{catLabel}</span>
                                  )}
                                  {docKindLabel && (
                                    <span className="activity-meta-chip mono">{docKindLabel}</span>
                                  )}
                                  {m.unread && (
                                    <span className="activity-unread-tag">{A.unreadBadge}</span>
                                  )}
                                </div>

                                <div className="activity-row-title-line">
                                  <Link href={m.href} className="activity-row-link">
                                    {movementTitleText(m, A)}
                                  </Link>
                                  {m.subtitle && (
                                    <span className="activity-row-subtitle mono">
                                      {m.subtitle}
                                    </span>
                                  )}
                                </div>

                                <div className="activity-row-meta mono">
                                  {m.actorName && (
                                    <span className="activity-row-actor">
                                      {m.actorName}
                                      {m.actorRole ? ` (${roleLabel(m.actorRole, lang)})` : ""}
                                    </span>
                                  )}
                                  <Link
                                    href={`/app/projects/${m.projectId}`}
                                    className="activity-row-site"
                                  >
                                    {m.projectName}
                                  </Link>
                                  {attLabel && <span>{attLabel}</span>}
                                  <span className="nowrap">
                                    {formatTimestamp(m.occurredAt, lang, data.now)}
                                  </span>
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                {hasMore && (
                  <div className="activity-load-more">
                    <span className="mono text-xs text-[var(--steel)] tabular">
                      {A.showingCount
                        .replace("{shown}", String(visibleEntries.length))
                        .replace("{total}", String(collapsedTimeline.length))}
                    </span>
                    <Link
                      href={activityHref({
                        windowDays: data.windowDays,
                        projectId: filters.projectId,
                        actorId: filters.actorId,
                        kind: filters.kind,
                        onlyUnread: filters.onlyUnread,
                        limit: nextLimit,
                      })}
                      scroll={false}
                      className="btn btn-ghost btn-sm"
                    >
                      {A.loadMore}
                    </Link>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
