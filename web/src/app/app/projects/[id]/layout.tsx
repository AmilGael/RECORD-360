import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireFreshSession } from "@/lib/auth/session";
import { getDict } from "@/i18n/server";
import { canManageProjectStructure, hasCompanyWideAccess } from "@/lib/authz/projects";
import { coverModel } from "@/lib/project/cover";
import { loadProject } from "@/lib/project/load";
import { MarkSiteSeen } from "@/components/mark-site-seen";
import { projectProgress } from "@/lib/project/progress";
import { projectTabHref } from "@/lib/project/tabs";
import { restoreProjectForm } from "@/app/actions/admin";
import { InlineActionForm } from "@/components/inline-action-form";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { ProjectBackButton } from "@/components/project-back-button";
import { ProjectTabs } from "@/components/project-tabs";
import { RenameProjectForm } from "@/components/project-edit-controls";
import { ArchiveButton } from "@/components/archive-button";
import { PurgeProjectButton } from "@/components/purge-project-button";
import { NewRegistroPicker } from "@/components/new-registro-picker";
import { OverflowMenu } from "@/components/overflow-menu";
import { Archive, QrCode, Upload } from "@/components/icons";

/**
 * Shared frame for everything under /app/projects/<id>: one compact strip (name,
 * state, owner, progress, two actions) and the tab strip. Only what every tab
 * needs sits here; team, cover and code live in the Equipo tab. A missing id and another tenant's id both give the same
 * 404, because `loadProject` applies the access scope.
 */
export default async function ProjectLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const sessionUser = await requireFreshSession().catch(() => redirect("/login"));
  const isAdmin = hasCompanyWideAccess(sessionUser.role);
  const isOwner = sessionUser.role === "ADMIN"; // delete/recycle is ADMIN-only
  const { t } = await getDict();
  const P = t.project;

  const project = await loadProject(id, sessionUser.id, sessionUser.companyId, sessionUser.role);
  if (!project) notFound();
  // Never call touchProjectSeen during server render: Next.js prefetches
  // visible `<Link>` targets from /app and the sidebar, which would mark
  // unvisited sites as seen. `<MarkSiteSeen />` records the visit on mount.

  const allPartidas = [...project.segments.flatMap((s) => s.partidas), ...project.partidas];
  const avg = projectProgress(allPartidas);
  // Partidas a new registro can go to: concluded ones are done.
  const open = (rows: typeof project.partidas) => rows.filter((p) => !p.completedAt).map((p) => ({ id: p.id, name: p.name }));
  const targets = [
    ...project.segments.map((s) => ({ id: s.id, name: s.name, partidas: open(s.partidas) })),
    { id: "ungrouped", name: P.ungrouped, partidas: open(project.partidas) },
  ].filter((group) => group.partidas.length > 0);
  const teamHref = projectTabHref(project.id, "equipo");
  const canImport = !project.archivedAt && await canManageProjectStructure(
    { id: sessionUser.id, companyId: sessionUser.companyId, role: sessionUser.role },
    project.id,
  );
  const cover = coverModel(project.coverImageKey);

  return (
    <div className="reveal">
      {!project.archivedAt && <MarkSiteSeen projectId={project.id} />}
      <Suspense fallback={null}>
        <ProjectBackButton projectId={project.id} labels={{ label: t.nav.back, aria: t.nav.backAria }} />
      </Suspense>
      <Breadcrumbs
        ariaLabel={t.breadcrumb.aria}
        items={[
          { label: t.nav.sites, href: "/app/obras" },
          { label: project.name },
        ]}
      />

      <header className="project-strip">
        <div className="project-strip-lead">
          {cover.kind === "image" && (
            <div className="project-cover is-thumb" aria-hidden="true">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="project-cover-img" src={cover.src} alt="" loading="eager" decoding="async" />
            </div>
          )}
          <div className="project-strip-main">
            <div className="project-strip-title">
              <h1 className="h-lg">{project.name}</h1>
              <span className={`state-badge ${project.archivedAt ? "is-archived" : "is-active"}`}>
                {project.archivedAt ? P.statusArchived : P.statusActive}
              </span>
            </div>
            <p className="project-strip-meta mono tabular">
              {project.ownerName && <span>{t.projectFields.owner}: {project.ownerName}</span>}
              <span>{P.stripProgress.replace("{pct}", String(avg))}</span>
              <span>{allPartidas.length === 1 ? P.stripPartidaOne : `${allPartidas.length} ${P.partidasWord}`}</span>
            </p>
          </div>
        </div>
        <div className="project-strip-actions">
          {!project.archivedAt && targets.length > 0 && (
            <NewRegistroPicker
              groups={targets}
              t={{
                newRegistro: P.newRegistro,
                pick: P.pickPartida,
                close: P.panelClose,
                searchPlaceholder: P.searchPartidas,
                noResults: t.ui.noResults,
                clearSearch: t.ui.clearSearch,
              }}
            />
          )}
          <OverflowMenu label={P.moreActions}>
            {canImport && <Link href={`/app/projects/${project.id}/importar`} className="icon-action">{P.importBudget}</Link>}
            {isAdmin && <RenameProjectForm projectId={project.id} currentName={project.name} t={{ rename: P.rename, save: P.save }} />}
            {isOwner && <Link href={`${teamHref}#portada`} className="icon-action"><Upload size={14} />{P.changeCover}</Link>}
            <Link href={`${teamHref}#codigo`} className="icon-action"><QrCode size={14} />{P.qrMenu}</Link>
            {isOwner && (project.archivedAt ? (
              <>
                <InlineActionForm action={restoreProjectForm} className="inline-confirm">
                  <input type="hidden" name="projectId" value={project.id} />
                  <button type="submit" className="icon-action"><Archive size={14} />{P.restoreProject}</button>
                </InlineActionForm>
                <PurgeProjectButton
                  projectId={project.id}
                  name={project.name}
                  t={{
                    purge: t.dash.purge,
                    purgeConfirm: t.dash.purgeConfirm,
                    yes: t.dash.yes,
                    no: t.dash.no,
                    cancel: t.dash.cancel,
                    confirmTypeLabel: t.dash.newSite,
                  }}
                />
              </>
            ) : (
              <ArchiveButton projectId={project.id} name={project.name} t={{ archive: t.dash.archive, title: t.dash.archiveTitle, body: t.dash.archiveBody, cancel: t.dash.cancel }} />
            ))}
          </OverflowMenu>
        </div>
      </header>

      <ProjectTabs
        projectId={project.id}
        ariaLabel={P.tabsLabel}
        labels={{
          partidas: P.tabPartidas,
          supervisiones: P.tabSupervisiones,
          planos: P.tabPlanos,
          solicitudes: P.tabSolicitudes,
          analitica: P.tabAnalytics,
          informes: P.tabInformes,
          equipo: P.tabEquipo,
        }}
      />

      {children}
    </div>
  );
}
