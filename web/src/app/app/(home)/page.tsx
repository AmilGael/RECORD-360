import { FileField } from "@/components/file-field";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import Link from "next/link";
import { getDict } from "@/i18n/server";
import { createProjectForm, restoreProjectForm } from "@/app/actions/admin";
import { InlineActionForm } from "@/components/inline-action-form";
import { PurgeProjectButton } from "@/components/purge-project-button";
import { SubmitButton } from "@/components/submit-button";
import { ArchiveButton } from "@/components/archive-button";
import { projectProgress } from "@/lib/project/progress";
import { formatDate, formatTimestamp } from "@/lib/format/datetime";
import type { Lang } from "@/i18n/dictionaries";
import { DashboardSearch } from "@/components/dashboard-search";
import { foldForSearch } from "@/lib/text/fold";
import { BackButton } from "@/components/back-button";
import { ProjectCover } from "@/components/project-cover";
import { AlertCircle, Folder, Plus } from "@/components/icons";
import { hasCompanyWideAccess, projectAccessWhere } from "@/lib/authz/projects";
import { openReminderWhere, openRequestWhere, overduePartidaWhere } from "@/lib/work/action-rules";
import { obraRisk, stalePartidaCount, type ObraRisk } from "@/lib/work/obra-risk";
import type { Role } from "@prisma/client";

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ view?: string; sort?: string; dir?: string }> }) {
  const session = await auth();
  const u = session!.user as { id: string; companyId: string; role: Role };
  const isAdmin = hasCompanyWideAccess(u.role);
  const isOwner = u.role === "ADMIN"; // only ADMIN may archive/restore (delete) projects
  const { lang, t } = await getDict();
  const D = t.dash;
  const { view, sort, dir } = await searchParams;

  // Table view: sortable general table for activas / archivadas
  const tableView = view === "activas" ? "activas" : view === "archivadas" && isAdmin ? "archivadas" : null;
  if (tableView) {
    let tableRows: { id: string; name: string; code: string; progress: number; resident: string; createdAt: Date }[] = [];
    const rows = await prisma.project.findMany({
      where: tableView === "activas"
        ? { ...projectAccessWhere(u), archivedAt: null }
        : { companyId: u.companyId, archivedAt: { not: null } },
      include: {
        partidas: { where: { deletedAt: null }, select: { progressPct: true } },
        assignments: { where: { role: "RESIDENT" }, take: 1, include: { user: { select: { name: true } } } },
      },
    });
    tableRows = rows.map((p) => ({
      id: p.id, name: p.name, code: p.registrationCode,
      progress: projectProgress(p.partidas),
      resident: p.assignments[0]?.user.name ?? D.noResident,
      createdAt: p.createdAt,
    }));
    const key = (["name", "code", "progress", "resident", "date"].includes(String(sort)) ? String(sort) : "name") as "name" | "code" | "progress" | "resident" | "date";
    const mul = dir === "desc" ? -1 : 1;
    tableRows.sort((a, b) => {
      if (key === "progress") return (a.progress - b.progress) * mul;
      if (key === "date") return (a.createdAt.getTime() - b.createdAt.getTime()) * mul;
      const av = key === "name" ? a.name : key === "code" ? a.code : a.resident;
      const bv = key === "name" ? b.name : key === "code" ? b.code : b.resident;
      return av.localeCompare(bv) * mul;
    });
    const th = (label: string, key: string) => {
      const nextDir = sort === key && dir !== "desc" ? "desc" : "asc";
      return (
        <th style={{ textAlign: "left", padding: "8px 10px" }}>
          <Link href={`/app?view=${tableView}&sort=${key}&dir=${nextDir}`} style={{ textDecoration: "none", color: "inherit" }}>
            {label}{sort === key ? (dir === "desc" ? " ↓" : " ↑") : ""}
          </Link>
        </th>
      );
    };
    return (
      <div className="reveal">
        <BackButton fallbackHref="/app" labels={{ label: t.nav.back, aria: t.nav.backAria }} />
        <h1 className="h-lg" style={{ margin: "10px 0 16px" }}>{tableView === "activas" ? D.tableTitleActive : D.tableTitleArchived}</h1>
        <div className="card" style={{ padding: 0, overflowX: "auto" }}>
          <table className="dash-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.86rem" }}>
            <thead><tr className="mono" style={{ fontSize: "0.75rem", borderBottom: "1px solid var(--line-strong)" }}>
              {th(D.colName, "name")}{th(D.colCode, "code")}{th(D.colProgress, "progress")}{th(D.colResident, "resident")}{th(D.colDate, "date")}
            </tr></thead>
            <tbody>
              {tableRows.map((r) => (
                <tr key={r.id} style={{ borderBottom: "1px solid var(--line, #8884)" }}>
                  <td data-label={D.colName} style={{ padding: "8px 10px" }}><Link href={`/app/projects/${r.id}`} style={{ color: "inherit" }}>{r.name}</Link></td>
                  <td data-label={D.colCode} className="mono" style={{ padding: "8px 10px", fontSize: "0.75rem" }}>{r.code}</td>
                  <td data-label={D.colProgress} style={{ padding: "8px 10px" }}>{r.progress}%</td>
                  <td data-label={D.colResident} style={{ padding: "8px 10px" }}>{r.resident}</td>
                  <td data-label={D.colDate} className="mono" style={{ padding: "8px 10px", fontSize: "0.75rem" }}>{formatDate(r.createdAt, lang as Lang)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
    prisma.partida.findMany({ where: overduePartidaWhere(u, now), select: { projectId: true } }),
  ]);
  const tally = (ids: string[]) => ids.reduce((m, id) => m.set(id, (m.get(id) ?? 0) + 1), new Map<string, number>());
  const critical = tally(openRequests.filter((r) => r.severity === "CRITICAL").map((r) => r.projectId));
  const overdue = tally([
    ...openRequests.filter((r) => r.severity !== "CRITICAL" && r.reminderDueAt && r.reminderDueAt < now).map((r) => r.projectId),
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
  const authors = authorIds.size > 0
    ? await prisma.user.findMany({ where: { id: { in: [...authorIds] }, companyId: u.companyId }, select: { id: true, name: true } })
    : [];
  const authorMap = new Map(authors.map((a) => [a.id, a.name]));

  const projectRows = projects.map((p) => {
    const pct = projectProgress(p.partidas);
    // Find the most recent registro across all partidas.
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
          p.partidas.map((pa) => ({ completedAt: pa.completedAt, lastActivityAt: pa.registros[0]?.serverCreatedAt ?? null })),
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

  return (
    <div className="reveal">
      {/* Header */}
      <div className="dash-header">
        <div>
          <div className="kicker">{D.kicker}</div>
          <h1 className="h-lg" style={{ fontSize: "clamp(2rem, 4.5vw, 2.8rem)", margin: "6px 0 0" }}>{D.title}</h1>
        </div>
        {/* The one place the obras are counted: the stencil numeral is the
            active count and the words beside it finish the sentence. */}
        <span className="counter">
          <span className="counter-stencil">{String(projectRows.length).padStart(2, "0")}</span>
          <span>{D.tabActive.toLowerCase()} · {archived.length} {D.tabArchived.toLowerCase()}</span>
        </span>
      </div>

      {/* Dual-column layout */}
      <div className="dash-layout">
        {/* Left column: project explorer */}
        <div>
          <DashboardSearch placeholder={D.search} label={D.search} />
          <div className="dash-table-link">
            <Link href="/app?view=activas">{D.openTable}</Link>
          </div>

          {/* Active projects */}
          <div className="repo-list" id="dash-active-list">
            {projectRows.length === 0 && (
              <div className="repo-list-empty">{D.empty}</div>
            )}
            {projectRows.map((p) => (
              <div key={p.id} className="repo-card project-card" data-name={foldForSearch(p.name)}>
                {/* The card link carries the project name as its text; the
                    cover is decorative (empty alt) and falls back to a
                    designed placeholder when missing or broken. */}
                <Link href={`/app/projects/${p.id}`} className="project-card-link">
                  <ProjectCover coverImageKey={p.coverImageKey} name={p.name} variant="card" />
                  <div className="project-card-body">
                    <div className="repo-title">{p.name}</div>
                    <div className="repo-meta">
                      <span>{p.partidas} {D.partidas}</span>
                      <span className="sep">·</span>
                      {/* The band (bottom edge) is the progress visualization
                          now — a second track widget here would say it twice.
                          The number stays as data in the meta voice. */}
                      <span className="progress-label">{p.progress}%</span>
                      {p.latestTime && (
                        <>
                          <span className="sep">·</span>
                          <span>{D.lastBy} {p.latestAuthor} · {p.latestTime}</span>
                        </>
                      )}
                      {!p.latestTime && (
                        <>
                          <span className="sep">·</span>
                          <span>{D.noUpdates}</span>
                        </>
                      )}
                    </div>
                    {p.risk && (
                      <div className={`project-risk is-${p.risk.kind}`}>
                        <AlertCircle size={13} /> {riskText(p.risk)}
                      </div>
                    )}
                  </div>
                </Link>
                {isOwner && (
                  <div className="project-card-actions">
                    <ArchiveButton projectId={p.id} name={p.name} t={{ archive: D.archive, title: D.archiveTitle, body: D.archiveBody, cancel: D.cancel }} />
                  </div>
                )}
                {/* Progress as paint on the card's bottom edge. */}
                <span className="plate-band-track" aria-hidden="true" />
                <span className={`plate-band${p.progress >= 100 ? " is-done" : ""}`} style={{ width: `${p.progress}%` }} aria-hidden="true" />
              </div>
            ))}
          </div>

          {/* Archived section */}
          {archived.length > 0 && (
            <div style={{ marginTop: 24 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline", marginBottom: 8 }}>
                <div className="kicker">{D.archived}</div>
                <Link href="/app?view=archivadas" className="dash-table-link">{D.openTableArchived}</Link>
              </div>
              <div className="repo-list">
                {archived.map((p) => (
                  <div key={p.id} className="repo-card" style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <div>
                      <div className="repo-title">
                        <span className="folder-icon" style={{ opacity: 0.4 }}><Folder size={14} /></span>
                        <span style={{ color: "var(--ink-soft)" }}>{p.name}</span>
                        <span className="state-badge is-archived">{t.project.statusArchived}</span>
                      </div>
                    </div>
                    {isOwner && (
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <InlineActionForm action={restoreProjectForm} className="inline-confirm">
                          <input type="hidden" name="projectId" value={p.id} />
                          <SubmitButton className="btn btn-ghost" style={{ padding: "0.35rem 0.8rem", fontSize: "0.75rem" }}>
                            {D.restore}
                          </SubmitButton>
                        </InlineActionForm>
                        <PurgeProjectButton
                          projectId={p.id}
                          t={{ purge: D.purge, purgeConfirm: D.purgeConfirm, yes: D.yes, no: D.no }}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right column: create panel */}
        {isAdmin && (
          <details className="panel-create" open={projectRows.length === 0}>
            <summary className="panel-create-summary">
              <span className="panel-create-icon" aria-hidden="true"><Plus size={17} /></span>
              <span className="panel-create-copy">
                <strong>{D.panelTitle}</strong>
                <span>{D.panelHint}</span>
              </span>
              <span className="panel-create-toggle">
                <span className="when-closed">{D.panelExpand}</span>
                <span className="when-open">{D.panelCollapse}</span>
                <span className="panel-create-chevron" aria-hidden="true">⌄</span>
              </span>
            </summary>
            <InlineActionForm action={createProjectForm} className="panel-create-body">
              <p className="panel-create-required">{D.requiredHint}</p>
              <div className="form-group">
                <label className="form-label" htmlFor="dash-name">{D.newSite} *</label>
                <input id="dash-name" name="name" placeholder="Torre Piantini 05" required className="input" />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="dash-desc">{D.newSiteDesc}</label>
                <input id="dash-desc" name="description" placeholder="Av. Winston Churchill, Ens. Naco" className="input" />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="dash-owner">{t.projectFields.owner} {t.common.optional}</label>
                <input id="dash-owner" name="ownerName" placeholder={t.projectFields.ownerPlaceholder} className="input" />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="dash-cover">{D.cover}</label>
                <FileField id="dash-cover" name="cover" accept="image/jpeg,image/png,image/webp" label={D.chooseCover} />
              </div>
              <SubmitButton className="btn btn-accent" style={{ width: "100%", marginTop: 4 }}>
                {D.create} <span className="arrow">→</span>
              </SubmitButton>
            </InlineActionForm>
          </details>
        )}
      </div>
    </div>
  );
}
