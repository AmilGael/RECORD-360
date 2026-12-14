import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { getDict } from "@/i18n/server";
import Link from "next/link";
import type { NotificationSeverity, Role } from "@prisma/client";
import { projectAccessWhere } from "@/lib/authz/projects";
import { EVENT_KEYS, type EventKey } from "@/lib/notifications/events";
import { countUnreadByLane, getNotificationSections } from "@/lib/notifications/sections";
import { notificationsHref } from "@/lib/notifications/href";
import { laneForNotificationQuery, type Lane } from "@/lib/work/action-rules";
import { BackButton } from "@/components/back-button";
import { FiltersSheet } from "@/components/filters-sheet";
import { Filter, Sliders } from "@/components/icons";
import { LocaleDateInput } from "@/components/locale-date-input";
import { NotificationsBoard } from "@/components/notifications-board";
import { CustomSelect } from "@/components/ui/select";
import { parseDayBound } from "@/lib/time/zone";

const SEVERITIES = ["SUCCESS", "IMPORTANT", "CRITICAL"] as const;
const PAGE_SIZE = 25;

type SearchParams = {
  lane?: string;
  q?: string;
  status?: string;
  projectId?: string;
  type?: string;
  severity?: string;
  from?: string;
  to?: string;
  up?: string;
  rp?: string;
};

function parsePage(raw: string | undefined): number {
  const n = parseInt(raw ?? "1", 10);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) return null;
  const sessionUser = session!.user as { id: string; companyId: string; role: Role };

  const { t, lang } = await getDict();
  const N = t.notifications;
  const F = N.filters;
  const U = t.ui;

  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const status: "unread" | "read" | "done" | undefined =
    sp.status === "unread" || sp.status === "read" || sp.status === "done" ? sp.status : undefined;
  const projectId = sp.projectId || undefined;
  const type: EventKey | undefined =
    sp.type && (EVENT_KEYS as readonly string[]).includes(sp.type)
      ? (sp.type as EventKey)
      : undefined;
  const severity: NotificationSeverity | undefined =
    sp.severity && (SEVERITIES as readonly string[]).includes(sp.severity)
      ? (sp.severity as NotificationSeverity)
      : undefined;
  // A type or critical severity names its own lane, so the filter cannot
  // open the lane that excludes those rows.
  const lane: Lane = laneForNotificationQuery(type, severity, sp.lane);
  const laneParam = lane === "activity" ? "activity" : undefined;
  const from = parseDayBound(sp.from, "start");
  const to = parseDayBound(sp.to, "end");
  const unreadPage = parsePage(sp.up);
  const readPage = parsePage(sp.rp);
  const hasActiveFilters = Boolean(q || status || projectId || type || severity || from || to);
  const hasExtraFilters = Boolean(q || projectId || type || severity || from || to);

  const [sections, unreadByLane, projects] = await Promise.all([
    getNotificationSections(
      userId,
      { lane, q: q || undefined, status, projectId, type, severity, from, to },
      { unreadPage, readPage, pageSize: PAGE_SIZE },
      lang,
    ),
    countUnreadByLane(userId),
    prisma.project.findMany({
      where: projectAccessWhere(sessionUser),
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  // Switching lanes keeps the filters that make sense in both.
  const laneHref = (target: Lane) =>
    notificationsHref({
      lane: target === "activity" ? "activity" : undefined,
      q: q || undefined,
      status,
      projectId,
      from: sp.from || undefined,
      to: sp.to || undefined,
    });

  const filtersNode = (
    <FiltersSheet title={F.sheetTitle}>
      <form action="/app/notifications" className="filter-bar">
        {laneParam && <input type="hidden" name="lane" value={laneParam} />}

        <label className="filter-field is-search">
          <span className="form-label">{F.searchPlaceholder}</span>
          <input
            type="search"
            name="q"
            defaultValue={sp.q ?? ""}
            placeholder={F.searchPlaceholder}
            className="input"
          />
        </label>

        <div className="filter-field">
          <span className="form-label">{F.statusLabel}</span>
          <CustomSelect
            key={`status-${sp.status ?? ""}`}
            name="status"
            defaultValue={sp.status ?? ""}
            ariaLabel={F.statusLabel}
            options={[
              { value: "", label: F.statusAll },
              { value: "unread", label: F.statusUnread },
              { value: "read", label: F.statusRead },
              { value: "done", label: F.statusDone },
            ]}
          />
        </div>

        <div className="filter-field">
          <span className="form-label">{F.projectLabel}</span>
          <CustomSelect
            key={`project-${sp.projectId ?? ""}`}
            name="projectId"
            defaultValue={sp.projectId ?? ""}
            ariaLabel={F.projectLabel}
            searchable={projects.length > 6}
            searchPlaceholder={t.dash.search}
            emptyText={U.noResults}
            options={[
              { value: "", label: F.projectAll },
              ...projects.map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
        </div>

        <div className="filter-field">
          <span className="form-label">{F.typeLabel}</span>
          <CustomSelect
            key={`type-${sp.type ?? ""}`}
            name="type"
            defaultValue={sp.type ?? ""}
            ariaLabel={F.typeLabel}
            searchable
            searchPlaceholder={F.searchPlaceholder}
            emptyText={U.noResults}
            options={[
              { value: "", label: F.typeAll },
              ...EVENT_KEYS.map((k) => ({ value: k, label: F.eventLabels[k] })),
            ]}
          />
        </div>

        <div className="filter-field">
          <span className="form-label">{F.severityLabel}</span>
          <CustomSelect
            key={`severity-${sp.severity ?? ""}`}
            name="severity"
            defaultValue={sp.severity ?? ""}
            ariaLabel={F.severityLabel}
            options={[
              { value: "", label: F.severityAll },
              { value: "SUCCESS", label: t.severity.success },
              { value: "IMPORTANT", label: t.severity.important },
              { value: "CRITICAL", label: t.severity.critical },
            ]}
          />
        </div>

        <div className="filter-field">
          <label className="form-label" htmlFor="notif-from">{F.fromLabel} {t.common.optional}</label>
          <LocaleDateInput
            key={`from-${sp.from ?? ""}`}
            id="notif-from"
            name="from"
            lang={lang}
            defaultValue={sp.from ?? ""}
            className="input"
          />
        </div>

        <div className="filter-field">
          <label className="form-label" htmlFor="notif-to">{F.toLabel} {t.common.optional}</label>
          <LocaleDateInput
            key={`to-${sp.to ?? ""}`}
            id="notif-to"
            name="to"
            lang={lang}
            defaultValue={sp.to ?? ""}
            className="input"
          />
        </div>

        <div className="filter-actions">
          <button type="submit" className="btn btn-ink btn-sm">
            <Filter size={13} />
            <span>{F.apply}</span>
          </button>
          {hasActiveFilters && (
            <Link href={notificationsHref({ lane: laneParam })} className="btn btn-ghost btn-sm">
              {F.clear}
            </Link>
          )}
        </div>
      </form>
    </FiltersSheet>
  );

  return (
    <div className="reveal page-narrow">
      <BackButton fallbackHref="/app" labels={{ label: t.nav.back, aria: t.nav.backAria }} />

      <header className="page-head">
        <div className="page-head-copy">
          <p className="kicker m-0">{U.notificationsKicker}</p>
          <div className="page-head-title">
            <h1 className="h-lg">{N.title}</h1>
          </div>
        </div>
        <div className="page-head-actions">
          <Link href="/app/settings#notificaciones" className="btn btn-ghost btn-sm">
            <Sliders size={13} />
            <span>{N.settingsLink}</span>
          </Link>
        </div>
      </header>

      <NotificationsBoard
        key={lane}
        filters={filtersNode}
        data={{ unread: sections.unread, read: sections.read }}
        pinned={sections.pinned}
        lane={lane}
        laneHrefs={{ action: laneHref("action"), activity: laneHref("activity") }}
        unreadByLane={unreadByLane}
        pageSize={PAGE_SIZE}
        query={{
          lane: laneParam,
          q: q || undefined,
          status,
          projectId,
          type,
          severity,
          from: sp.from || undefined,
          to: sp.to || undefined,
          up: unreadPage,
          rp: readPage,
        }}
        status={status}
        hasExtraFilters={hasExtraFilters}
        lang={lang}
        labels={{
          lanesLabel: N.lanesLabel,
          laneAction: N.laneAction,
          laneActivity: N.laneActivity,
          markAllRead: N.markAllRead,
          pinnedSection: N.pinnedSection,
          unreadSection: N.unreadSection,
          readSection: N.readSection,
          doneSection: N.doneSection,
          unreadCaughtUp: lane === "action" ? N.actionCaughtUp : N.unreadCaughtUp,
          readEmpty: N.readEmpty,
          doneEmpty: N.doneEmpty,
          noResults: F.noResults,
          markReadSelected: N.markReadSelected,
          done: N.done,
          select: N.select,
          selectAll: U.selectAll,
          clearSelection: U.clearSelection,
          selectedOne: N.selectedOne,
          selectedMany: N.selectedMany,
          rollup: N.rollup,
          ungrouped: t.project.ungrouped,
          unreadPager: N.unreadPager,
          readPager: N.readPager,
          pageEmpty: N.pageEmpty,
          pageEmptyHint: N.pageEmptyHint,
          goToPage: N.goToPage,
          pager: t.pager,
          severity: t.severity,
          savedChanges: U.savedChanges,
          actionError: t.serverErrors.generic,
          clearFilters: F.clear,
          goToHome: U.goToHome,
          emptyHint: t.pendingWork.emptyHint,
        }}
      />
    </div>
  );
}
