import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireFreshSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { getDict } from "@/i18n/server";
import { hasCompanyWideAccess } from "@/lib/authz/projects";
import { loadProject } from "@/lib/project/load";
import { projectTabHref } from "@/lib/project/tabs";
import { pageWindow } from "@/lib/feed/paginate";
import { PlanosTab } from "@/components/planos-tab";
import type { DocumentKind } from "@prisma/client";

const PLANOS_PAGE_SIZE = 48;
const PLANOS_KINDS: DocumentKind[] = ["PLANO", "PLANO_ACTUALIZADO"];

export default async function PlanosPage({
  params, searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ pq?: string; page?: string }>;
}) {
  const { id } = await params;
  const { pq, page } = await searchParams;
  const sessionUser = await requireFreshSession().catch(() => redirect("/login"));
  const { lang, t } = await getDict();
  const isAdmin = hasCompanyWideAccess(sessionUser.role);

  // Same 404 for a missing id and another tenant's id.
  const project = await loadProject(id, sessionUser.id, sessionUser.companyId, sessionUser.role);
  if (!project) notFound();
  const canEditStructure = isAdmin || project.assignments.some((a) => a.userId === sessionUser.id);

  const query = typeof pq === "string" ? pq : "";
  const where = { projectId: id, kind: { in: PLANOS_KINDS } };
  const requestedPage = Math.max(1, parseInt(page ?? "1", 10) || 1);
  const total = await prisma.document.count({ where });
  const pagination = pageWindow(total, requestedPage, PLANOS_PAGE_SIZE);
  const docs = await prisma.document.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: pagination.skip,
    take: PLANOS_PAGE_SIZE,
  });
  const uploaderIds = [...new Set(docs.map((d) => d.uploadedById))];
  const uploaders = uploaderIds.length
    ? await prisma.user.findMany({ where: { id: { in: uploaderIds }, companyId: sessionUser.companyId }, select: { id: true, name: true } })
    : [];
  const docAuthorMap = new Map(uploaders.map((u) => [u.id, u.name]));

  const pageHref = (targetPage: number) =>
    projectTabHref(project.id, "planos", {
      pq: query || undefined,
      page: targetPage > 1 ? String(targetPage) : undefined,
    });

  return (
    <div className="tab-stage">
      <PlanosTab
        projectId={project.id}
        docs={docs}
        authorMap={docAuthorMap}
        lang={lang}
        isAdmin={isAdmin}
        canEdit={canEditStructure}
        initialQuery={query}
        t={{
          empty: t.planos.empty, upload: t.planos.uploadByKind.PLANO, file: t.planos.file, choose: t.planos.choose, fileRequired: t.serverErrors.fileRequired, title: t.planos.title,
          error: t.planos.error, uploadedBy: t.planos.uploadedBy, view: t.planos.view,
          search: t.planos.search, searchCount: t.planos.searchCount, searchEmpty: t.planos.searchEmpty,
          searchClear: t.planos.searchClear, updated: t.planos.updated, defaultName: t.planos.defaultName,
          back: t.planos.back, zoomIn: t.planos.zoomIn, zoomOut: t.planos.zoomOut,
          viewerLoading: t.planos.viewerLoading, viewerError: t.planos.viewerError, viewerTruncated: t.planos.viewerTruncated,
          backfill: t.planos.backfill, backfillProgress: t.planos.backfillProgress, backfillDone: t.planos.backfillDone,
          fileTypes: t.planos.fileTypes,
        }}
      />
      {pagination.totalPages > 1 && (
        <nav className="notif-pager" aria-label={t.pager.pageLabel}>
          {pagination.hasNewer ? (
            <Link href={pageHref(pagination.page - 1)} className="btn btn-ghost btn-sm">
              {t.pager.newer}
            </Link>
          ) : (
            <span className="notif-pager-spacer" />
          )}
          <span className="kicker text-steel tabular">
            {t.pager.pageLabel} {pagination.page} {t.pager.ofLabel} {pagination.totalPages}
          </span>
          {pagination.hasOlder ? (
            <Link href={pageHref(pagination.page + 1)} className="btn btn-ghost btn-sm">
              {t.pager.older}
            </Link>
          ) : (
            <span className="notif-pager-spacer" />
          )}
        </nav>
      )}
    </div>
  );
}
