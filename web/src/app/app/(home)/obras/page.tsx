import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import Link from "next/link";
import { getDict } from "@/i18n/server";
import { restoreProjectForm } from "@/app/actions/admin";
import { ArchiveButton } from "@/components/archive-button";
import { BackButton } from "@/components/back-button";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DashboardSearch } from "@/components/dashboard-search";
import { EmptyState } from "@/components/empty-state";
import { HomeCreateSheet } from "@/components/home-create-sheet";
import { HomeTabs } from "@/components/home-tabs";
import { AlertCircle, Folder, GridIcon, ListIcon, RotateCw } from "@/components/icons";
import { OverflowMenu } from "@/components/overflow-menu";
import { ProjectCover } from "@/components/project-cover";
import { PurgeProjectButton } from "@/components/purge-project-button";
import { Disclosure } from "@/components/ui/disclosure";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { projectProgress } from "@/lib/project/progress";
import { formatDate, formatTimestamp } from "@/lib/format/datetime";
import type { Lang } from "@/i18n/dictionaries";
import { foldForSearch } from "@/lib/text/fold";
import { hasCompanyWideAccess, projectAccessWhere } from "@/lib/authz/projects";
import { openReminderWhere, openRequestWhere, overduePartidaWhere } from "@/lib/work/action-rules";
import { obraRisk, stalePartidaCount, type ObraRisk } from "@/lib/work/obra-risk";
import type { Role } from "@prisma/client";

export default async function ObrasPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; sort?: string; dir?: string }>;
}) {
  const session = await auth();
  const u = session!.user as { id: string; companyId: string; role: Role };
  const isAdmin = hasCompanyWideAccess(u.role);
  const isOwner = u.role === "ADMIN";
  const { lang, t } = await getDict();
  const D = t.dash;
  const U = t.ui;
  const A = t.activity;
  const { view, sort, dir } = await searchParams;

  const createSheetCopy = {
    panelTitle: D.panelTitle,
    panelHint: D.panelHint,
    requiredHint: D.requiredHint,
    newSite: D.newSite,
    newSiteDesc: D.newSiteDesc,
    siteNamePlaceholder: U.siteNamePlaceholder,
    siteLocationPlaceholder: U.siteLocationPlaceholder,
    ownerLabel: `${t.projectFields.owner} ${t.common.optional}`,
    ownerPlaceholder: t.projectFields.ownerPlaceholder,
    coverLabel: D.cover,
    chooseCover: D.chooseCover,
    coverHint: U.coverHint,
    create: D.create,
    close: t.sheet.close,
    savedChanges: U.savedChanges,
  };

  const viewSegments = [
    {
      value: "cards",
      label: (
        <span className="inline-flex items-center gap-1.5">
          <GridIcon size={14} />
          <span>{U.cardsView}</span>
        </span>
      ),
      href: "/app/obras",
    },
    {
      value: "table",
      label: (
        <span className="inline-flex items-center gap-1.5">
          <ListIcon size={14} />
          <span>{U.tableView}</span>
        </span>
      ),
      href: "/app/obras?view=activas",
    },
  ];

  // Table view: sortable general table for activas / archivadas
  const tableView =
    view === "activas" ? "activas" : view === "archivadas" && isAdmin ? "archivadas" : null;
  if (tableView) {
    const rows = await prisma.project.findMany({
      where:
        tableView === "activas"
          ? { ...projectAccessWhere(u), archivedAt: null }
          : { companyId: u.companyId, archivedAt: { not: null } },
      include: {
        partidas: { where: { deletedAt: null }, select: { progressPct: true } },
        assignments: {
          where: { role: "RESIDENT" },
          take: 1,
          include: { user: { select: { name: true } } },
        },
      },
    });

    const tableRows = rows.map((p) => ({
      id: p.id,
      name: p.name,
      code: p.registrationCode,
      progress: projectProgress(p.partidas),
      resident: p.assignments[0]?.user.name ?? D.noResident,
      createdAt: p.createdAt,
    }));

    const activeSort = (
      ["name", "code", "progress", "resident", "date"].includes(String(sort))
        ? String(sort)
        : "name"
    ) as "name" | "code" | "progress" | "resident" | "date";
    const isDesc = dir === "desc";
    const mul = isDesc ? -1 : 1;

    tableRows.sort((a, b) => {
      if (activeSort === "progress") return (a.progress - b.progress) * mul;
      if (activeSort === "date") return (a.createdAt.getTime() - b.createdAt.getTime()) * mul;
      const av = activeSort === "name" ? a.name : activeSort === "code" ? a.code : a.resident;
      const bv = activeSort === "name" ? b.name : activeSort === "code" ? b.code : b.resident;
      return av.localeCompare(bv) * mul;
    });

    const renderHeader = (label: string, colKey: typeof activeSort) => {
      const sorted = activeSort === colKey && (sort !== undefined || colKey === "name");
      const nextDir = sorted && !isDesc ? "desc" : "asc";
      const ariaSort: "ascending" | "descending" | "none" = sorted
        ? isDesc
          ? "descending"
          : "ascending"
        : "none";

      return (
        <th aria-sort={ariaSort}>
          <Link
            href={`/app/obras?view=${tableView}&sort=${colKey}&dir=${nextDir}`}
            className="dash-table-sort"
          >
            <span>{label}</span>
            {sorted && <span aria-hidden="true">{isDesc ? "↓" : "↑"}</span>}
          </Link>
        </th>
      );
    };

    return (
      <div className="reveal">
        {tableView === "archivadas" && (
          <BackButton fallbackHref="/app/obras" labels={{ label: t.nav.back, aria: t.nav.backAria }} />
        )}
        <header className="page-head">
          <div className="page-head-copy">
            <div className="kicker">{U.homeKicker}</div>
            <div className="page-head-title">
              <h1 className="h-xl">
                {tableView === "activas" ? D.tableTitleActive : D.tableTitleArchived}
              </h1>
              <span className="page-count-pill">{tableRows.length}</span>
            </div>
          </div>
          <div className="page-head-actions">
            <SegmentedControl
              items={viewSegments}
              // Archivadas is neither view, so no segment is marked current there.
              value={tableView === "activas" ? "table" : "archived"}
              ariaLabel={U.viewSwitch}
            />
            {isAdmin && <HomeCreateSheet t={createSheetCopy} />}
          </div>
        </header>

        <HomeTabs
          ariaLabel={A.tabsLabel}
          labels={{ activity: A.tabActivity, sites: A.tabSites }}
        />

        {tableRows.length === 0 ? (
          <div className="mt-5">
            <EmptyState
              icon={<Folder size={18} />}
              title={D.empty}
              hint={D.panelHint}
              action={{ href: "/app/obras", label: U.cardsView }}
            />
          </div>
        ) : (
          <div className="data-table-wrap mt-5">
            <table className="dash-table">
              <thead>
                <tr>
                  {renderHeader(D.colName, "name")}
                  {renderHeader(D.colCode, "code")}
                  {renderHeader(D.colProgress, "progress")}
                  {renderHeader(D.colResident, "resident")}
                  {renderHeader(D.colDate, "date")}
                </tr>
              </thead>
              <tbody>
                {tableRows.map((r) => (
                  <tr key={r.id}>
                    <td data-label={D.colName}>
                      <Link
                        href={`/app/projects/${r.id}`}
                        className="font-semibold text-[var(--ink)] hover:text-[var(--accent-text)] no-underline"
                      >
                        {r.name}
                      </Link>
                    </td>
                    <td data-label={D.colCode} className="mono text-[0.75rem] text-[var(--steel)]">
                      {r.code}
                    </td>
                    <td data-label={D.colProgress} className="mono tabular font-semibold">
                      {r.progress}%
                    </td>
                    <td data-label={D.colResident}>{r.resident}</td>
                    <td data-label={D.colDate} className="mono text-[0.75rem] text-[var(--steel)]">
                      {formatDate(r.createdAt, lang as Lang)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  // Fetch active projects with their partidas AND the single most-recent registro per project
  const projects = await prisma.project.findMany({
    where: { ...projectAccessWhere(u), archivedAt: null },
    orderBy: { createdAt: "desc" },
    include: {
      partidas: {
        where: { deletedAt: null },
        select: {
          progressPct: true,
          completedAt: true,
          registros: {
            orderBy: { serverCreatedAt: "desc" },
            take: 1,
            select: { serverCreatedAt: true, authorId: true },
          },
        },
      },
    },
  });

  // What is waiting on each obra, by the same rules Pendientes uses.
  const now = new Date();
  const [openRequests, overdueReminders, overduePartidas] = await Promise.all([
    prisma.changeRequest.findMany({
      where: openRequestWhere(u),
      select: { projectId: true, severity: true, reminderDueAt: true },
    }),
    prisma.registro.findMany({
      where: { ...openReminderWhere(u), reminderDueAt: { lt: now } },
      select: { partida: { select: { projectId: true } } },
    }),
    prisma.partida.findMany({
      where: overduePartidaWhere(u, now),
      select: { projectId: true },
    }),
  ]);
  const tally = (ids: string[]) =>
    ids.reduce((m, id) => m.set(id, (m.get(id) ?? 0) + 1), new Map<string, number>());
  const critical = tally(
    openRequests.filter((r) => r.severity === "CRITICAL").map((r) => r.projectId),
  );
  const overdue = tally([
    ...openRequests
      .filter((r) => r.severity !== "CRITICAL" && r.reminderDueAt && r.reminderDueAt < now)
      .map((r) => r.projectId),
    ...overdueReminders.map((r) => r.partida.projectId),
    ...overduePartidas.map((p) => p.projectId),
  ]);
  const riskText = (r: ObraRisk) => {
    const [one, many] = {
      critical: [D.riskCriticalOne, D.riskCriticalMany],
      overdue: [D.riskOverdueOne, D.riskOverdueMany],
      stale: [D.riskStaleOne, D.riskStaleMany],
    }[r.kind];
    return r.count === 1 ? one : many.replace("{count}", String(r.count));
  };

  // Fetch author names for the most recent registros
  const authorIds = new Set<string>();
  for (const p of projects) {
    for (const pa of p.partidas) {
      if (pa.registros[0]) authorIds.add(pa.registros[0].authorId);
    }
  }
  const authors =
    authorIds.size > 0
      ? await prisma.user.findMany({
          where: { id: { in: [...authorIds] }, companyId: u.companyId },
          select: { id: true, name: true },
        })
      : [];
  const authorMap = new Map(authors.map((a) => [a.id, a.name]));

  const projectRows = projects.map((p) => {
    const pct = projectProgress(p.partidas);
    let latest: { serverCreatedAt: Date; authorId: string } | null = null;
    for (const pa of p.partidas) {
      const r = pa.registros[0];
      if (r && (!latest || r.serverCreatedAt > latest.serverCreatedAt)) {
        latest = r;
      }
    }
    return {
      id: p.id,
      name: p.name,
      progress: pct,
      partidas: p.partidas.length,
      latestAuthor: latest ? authorMap.get(latest.authorId) ?? t.common.unknownName : null,
      latestTime: latest ? formatTimestamp(latest.serverCreatedAt, lang as Lang) : null,
      risk: obraRisk({
        critical: critical.get(p.id) ?? 0,
        overdue: overdue.get(p.id) ?? 0,
        stale: stalePartidaCount(
          p.partidas.map((pa) => ({
            completedAt: pa.completedAt,
            lastActivityAt: pa.registros[0]?.serverCreatedAt ?? null,
          })),
          now.getTime(),
        ),
      }),
      coverImageKey: p.coverImageKey,
    };
  });

  const archived = isAdmin
    ? await prisma.project.findMany({
        where: { companyId: u.companyId, archivedAt: { not: null } },
        orderBy: { archivedAt: "desc" },
      })
    : [];

  const countPillText =
    isAdmin && archived.length > 0
      ? `${projectRows.length} ${D.tabActive.toLowerCase()} · ${archived.length} ${D.tabArchived.toLowerCase()}`
      : `${projectRows.length} ${D.tabActive.toLowerCase()}`;

  return (
    <div className="reveal">
      <header className="page-head">
        <div className="page-head-copy">
          <div className="kicker">{U.homeKicker}</div>
          <div className="page-head-title">
            <h1 className="h-xl">{D.title}</h1>
            <span className="page-count-pill">{countPillText}</span>
          </div>
        </div>
        {isAdmin && (
          <div className="page-head-actions">
            <HomeCreateSheet t={createSheetCopy} />
          </div>
        )}
      </header>

      <HomeTabs
        ariaLabel={A.tabsLabel}
        labels={{ activity: A.tabActivity, sites: A.tabSites }}
        sitesCount={projectRows.length}
      />

      <div className="dash-toolbar mt-5">
        <DashboardSearch
          placeholder={D.search}
          label={D.search}
          noResults={U.noResults}
          clearSearch={U.clearSearch}
        />
        <SegmentedControl
          items={viewSegments}
          value="cards"
          ariaLabel={U.viewSwitch}
        />
      </div>

      <div id="dash-search-empty" />

      {projectRows.length === 0 ? (
        <EmptyState
          icon={<Folder size={18} />}
          title={D.empty}
          hint={D.panelHint}
          action={
            isAdmin ? (
              <HomeCreateSheet t={createSheetCopy} />
            ) : (
              { href: "/app/pending", label: t.pendingWork.navLabel }
            )
          }
        />
      ) : (
        <div id="dash-active-list" className="project-grid">
          {projectRows.map((p) => (
            <article key={p.id} className="project-card" data-name={foldForSearch(p.name)}>
              <Link href={`/app/projects/${p.id}`} className="project-card-link">
                <ProjectCover coverImageKey={p.coverImageKey} name={p.name} variant="card" />
                <div className="project-card-body">
                  <div className="repo-title">{p.name}</div>
                  <div className="repo-meta">
                    <span>
                      {p.partidas} {D.partidas}
                    </span>
                    <span className="sep">·</span>
                    {p.latestTime ? (
                      <span>
                        {D.lastBy} {p.latestAuthor} · <span className="nowrap">{p.latestTime}</span>
                      </span>
                    ) : (
                      <span>{D.noUpdates}</span>
                    )}
                  </div>
                  {p.risk && (
                    <div className={`project-risk is-${p.risk.kind}`}>
                      <AlertCircle size={13} />
                      <span>{riskText(p.risk)}</span>
                    </div>
                  )}
                  <div className="project-card-progress">
                    <span className="project-card-pct">{p.progress}%</span>
                  </div>
                </div>
              </Link>

              {isOwner && (
                <div className="project-card-menu">
                  <OverflowMenu label={t.project.moreActions}>
                    <ArchiveButton
                      projectId={p.id}
                      name={p.name}
                      t={{
                        archive: D.archive,
                        title: D.archiveTitle,
                        body: D.archiveBody,
                        cancel: D.cancel,
                      }}
                    />
                  </OverflowMenu>
                </div>
              )}

              {/* The band sits inside its track, which rounds and clips it to the card's corners. */}
              <span className="plate-band-track" aria-hidden="true">
                <span
                  className={`plate-band${p.progress >= 100 ? " is-done" : ""}`}
                  style={{ width: `${p.progress}%` }}
                />
              </span>
            </article>
          ))}
        </div>
      )}

      {archived.length > 0 && (
        <section id="dash-archived-section" className="mt-7">
          <Disclosure title={D.archived} count={archived.length}>
            <div className="border-t border-[var(--line)]">
              <div className="flex items-center justify-end px-4 py-2.5 border-b border-[var(--line)]">
                <Link href="/app/obras?view=archivadas" className="btn btn-ghost btn-sm">
                  {D.openTableArchived}
                </Link>
              </div>
              <div id="dash-archived-list">
                {archived.map((p) => (
                  <div
                    key={p.id}
                    className="archived-row"
                    data-name={foldForSearch(p.name)}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
                      <span className="text-[var(--steel)] opacity-70 inline-flex" aria-hidden="true">
                        <Folder size={15} />
                      </span>
                      <Link
                        href={`/app/projects/${p.id}`}
                        className="font-semibold text-[var(--ink-soft)] hover:text-[var(--ink)] no-underline truncate"
                      >
                        {p.name}
                      </Link>
                      <span className="state-badge is-archived">
                        {t.project.statusArchived}
                      </span>
                    </div>
                    {isOwner && (
                      <div className="archived-row-actions">
                        <ConfirmDialog
                          action={restoreProjectForm}
                          fields={{ projectId: p.id }}
                          trigger={
                            <>
                              <RotateCw size={13} />
                              <span>{D.restore}</span>
                            </>
                          }
                          triggerClassName="btn btn-ghost btn-sm"
                          title={`${D.restore}: ${p.name}`}
                          body={D.restoreBody}
                          confirmLabel={D.restore}
                          cancelLabel={D.cancel}
                        />
                        <PurgeProjectButton
                          projectId={p.id}
                          name={p.name}
                          t={{
                            purge: D.purge,
                            purgeConfirm: D.purgeConfirm,
                            yes: D.yes,
                            no: D.no,
                            cancel: D.cancel,
                            confirmTypeLabel: D.newSite,
                          }}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </Disclosure>
        </section>
      )}
    </div>
  );
}
