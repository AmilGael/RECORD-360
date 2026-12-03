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
import { FiltersSheet } from "@/components/filters-sheet";
import { LocaleDateInput } from "@/components/locale-date-input";
import { BackButton } from "@/components/back-button";
import { NotificationsBoard } from "@/components/notifications-board";
import { parseDayBound } from "@/lib/time/zone";

const SEVERITIES = ["SUCCESS", "IMPORTANT", "CRITICAL"] as const;
const PAGE_SIZE = 25;

type SearchParams = {
  lane?: string; q?: string; status?: string; projectId?: string; type?: string; severity?: string; from?: string; to?: string; up?: string; rp?: string;
};

function parsePage(raw: string | undefined): number {
  const n = parseInt(raw ?? "1", 10);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) return null;
  const sessionUser = session!.user as { id: string; companyId: string; role: Role };

  const { t, lang } = await getDict();
  const N = t.notifications;
  const F = N.filters;

  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const status: "unread" | "read" | "done" | undefined =
    sp.status === "unread" || sp.status === "read" || sp.status === "done" ? sp.status : undefined;
  const projectId = sp.projectId || undefined;
  const type: EventKey | undefined = sp.type && (EVENT_KEYS as readonly string[]).includes(sp.type) ? (sp.type as EventKey) : undefined;
  const severity: NotificationSeverity | undefined =
    sp.severity && (SEVERITIES as readonly string[]).includes(sp.severity) ? (sp.severity as NotificationSeverity) : undefined;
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
    ),
    countUnreadByLane(userId),
    prisma.project.findMany({ where: projectAccessWhere(sessionUser), select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  // Switching lanes keeps the filters that make sense in both.
  const laneHref = (to: Lane) => notificationsHref({
    lane: to === "activity" ? "activity" : undefined,
    q: q || undefined, status, projectId, from: sp.from || undefined, to: sp.to || undefined,
  });

  return (
    <div className="reveal" style={{ maxWidth: 720, margin: "0 auto" }}>
      <BackButton fallbackHref="/app" labels={{ label: t.nav.back, aria: t.nav.backAria }} />
      <p className="kicker">{N.title.toUpperCase()}</p>
      <h1 className="h-lg" style={{ fontSize: "clamp(1.9rem, 4vw, 2.7rem)", margin: "10px 0 20px" }}>{N.title}</h1>

      <FiltersSheet title={F.sheetTitle}>
        <form action="/app/notifications" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 16, alignItems: "end" }}>
          {laneParam && <input type="hidden" name="lane" value={laneParam} />}
          <label className="form-group" style={{ flex: "1 1 220px", margin: 0 }}>
            <span className="form-label">{F.searchPlaceholder} {t.common.optional}</span>
            <input type="text" name="q" defaultValue={sp.q ?? ""} placeholder={F.searchPlaceholder} className="input" />
          </label>
          <label className="form-group" style={{ margin: 0 }}>
            <span className="form-label">{F.statusLabel} {t.common.optional}</span>
            <select name="status" defaultValue={sp.status ?? ""} className="input">
              <option value="">{F.statusAll}</option>
              <option value="unread">{F.statusUnread}</option>
              <option value="read">{F.statusRead}</option>
              <option value="done">{F.statusDone}</option>
            </select>
          </label>
          <label className="form-group" style={{ margin: 0 }}>
            <span className="form-label">{F.projectLabel} {t.common.optional}</span>
            <select name="projectId" defaultValue={sp.projectId ?? ""} className="input">
              <option value="">{F.projectAll}</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>
          <label className="form-group" style={{ margin: 0 }}>
            <span className="form-label">{F.typeLabel} {t.common.optional}</span>
            <select name="type" defaultValue={sp.type ?? ""} className="input">
              <option value="">{F.typeAll}</option>
              {EVENT_KEYS.map((k) => (
                <option key={k} value={k}>{F.eventLabels[k]}</option>
              ))}
            </select>
          </label>
          <label className="form-group" style={{ margin: 0 }}>
            <span className="form-label">{F.severityLabel} {t.common.optional}</span>
            <select name="severity" defaultValue={sp.severity ?? ""} className="input">
              <option value="">{F.severityAll}</option>
              <option value="SUCCESS">{t.severity.success}</option>
              <option value="IMPORTANT">{t.severity.important}</option>
              <option value="CRITICAL">{t.severity.critical}</option>
            </select>
          </label>
          <label className="form-group" style={{ margin: 0 }}>
            <span className="form-label">{F.fromLabel} {t.common.optional}</span>
            <LocaleDateInput key={`from-${sp.from ?? ""}`} name="from" lang={lang} defaultValue={sp.from ?? ""} className="input" />
          </label>
          <label className="form-group" style={{ margin: 0 }}>
            <span className="form-label">{F.toLabel} {t.common.optional}</span>
            <LocaleDateInput key={`to-${sp.to ?? ""}`} name="to" lang={lang} defaultValue={sp.to ?? ""} className="input" />
          </label>
          <button type="submit" className="btn btn-ghost" style={{ fontSize: "0.82rem" }}>{F.apply}</button>
          {hasActiveFilters && (
            <Link href={notificationsHref({ lane: laneParam })} className="btn btn-ghost" style={{ fontSize: "0.82rem" }}>{F.clear}</Link>
          )}
        </form>
      </FiltersSheet>

      <NotificationsBoard
        key={lane}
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
          selectedOne: N.selectedOne,
          selectedMany: N.selectedMany,
          rollup: N.rollup,
          ungrouped: t.project.ungrouped,
          unreadPager: N.unreadPager,
          readPager: N.readPager,
          pager: t.pager,
          severity: t.severity,
        }}
      />
    </div>
  );
}
