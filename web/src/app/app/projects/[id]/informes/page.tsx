import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { requireFreshSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { getDict } from "@/i18n/server";
import { projectAccessWhere } from "@/lib/authz/projects";
import { loadProject } from "@/lib/project/load";
import { expireInformes } from "@/lib/informes/lifecycle";
import { informeErrorText } from "@/lib/informes/error-text";
import { formatTimestamp } from "@/lib/format/datetime";
import { InformesHistory, InformesTab } from "@/components/informes-tab";
import { SlowLoad } from "@/components/slow-load";
import { UpdatedAgo } from "@/components/updated-ago";
import type { Role } from "@prisma/client";
import type { Dict, Lang } from "@/i18n/dictionaries";

export default async function InformesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sessionUser = await requireFreshSession().catch(() => redirect("/login"));
  const { lang, t } = await getDict();

  // Same 404 for a missing id and another tenant's id.
  const project = await loadProject(id, sessionUser.id, sessionUser.companyId, sessionUser.role);
  if (!project) notFound();

  const allPartidas = [...project.segments.flatMap((s) => s.partidas), ...project.partidas];

  // The seal gates the form, so it stays on the first paint. The history
  // streams under it.
  const companyHasSeal = Boolean(
    (await prisma.company.findUnique({ where: { id: sessionUser.companyId }, select: { sealKey: true } }))?.sealKey,
  );

  return (
    <InformesTab
      projectId={project.id}
      lang={lang}
      now={Date.now()}
      segments={project.segments.map((s) => ({ id: s.id, name: s.name }))}
      partidas={allPartidas.map((p) => ({ id: p.id, name: p.name }))}
      informes={[]}
      t={t.informes}
      archetypes={t.archetypes}
      ui={{
        archetypeDesc: t.ui.archetypeDesc,
        noResults: t.ui.noResults,
        historyHeading: t.ui.historyHeading,
      }}
      hasCompanySeal={companyHasSeal}
      isAdmin={sessionUser.role === "ADMIN"}
      downloadError={t.serverErrors.generic}
      history={
        <Suspense fallback={<SlowLoad label={t.informes.loading} slow={t.informes.slow} variant="informes" />}>
          <InformesHistorySection
            projectId={id}
            sessionUser={sessionUser}
            lang={lang}
            t={t}
          />
        </Suspense>
      }
    />
  );
}

async function InformesHistorySection({
  projectId, sessionUser, lang, t,
}: {
  projectId: string;
  sessionUser: { id: string; companyId: string; role: Role };
  lang: Lang;
  t: Dict;
}) {
  await expireInformes(projectId, sessionUser.companyId);
  const informeRows = await prisma.informe.findMany({
    where: { projectId, project: projectAccessWhere(sessionUser) },
    orderBy: { createdAt: "desc" },
    take: 30,
    select: {
      id: true, brief: true, createdAt: true, requestedById: true, requesterName: true, segmentId: true, partidaId: true,
      archetype: true, status: true, errorMessage: true, startedAt: true, retry: { select: { id: true } },
    },
  });
  const informeRequesterIds = [...new Set(informeRows.filter((i) => i.requesterName === null).map((i) => i.requestedById))];
  const informeRequesters = informeRequesterIds.length
    ? await prisma.user.findMany({ where: { id: { in: informeRequesterIds }, companyId: sessionUser.companyId }, select: { id: true, name: true } })
    : [];
  const informeRequesterMap = new Map(informeRequesters.map((u) => [u.id, u.name]));
  const nowMs = Date.now();

  return (
    <div className="flex flex-col gap-3">
      <div className="analitica-header-bar">
        <h2 className="h-md m-0">{t.ui.historyHeading}</h2>
        <UpdatedAgo generatedAt={nowMs} justNow={t.informes.updatedJustNow} minutes={t.informes.updatedMinutes} />
      </div>
      <InformesHistory
        now={nowMs}
        t={t.informes}
        downloadError={t.serverErrors.generic}
        emptyHint={t.informes.hint}
        informes={informeRows.map((i) => ({
          id: i.id,
          brief: i.brief,
          createdAt: formatTimestamp(i.createdAt, lang),
          requesterName: i.requesterName ?? informeRequesterMap.get(i.requestedById) ?? t.common.unknownName,
          scopeLabel: i.partidaId ? t.informes.scopePartida : i.segmentId ? t.informes.scopeSegment : t.informes.scopeProject,
          archetypeLabel: i.archetype === "OWNER" ? t.archetypes.owner
            : i.archetype === "SENIOR_MANAGEMENT" ? t.archetypes.senior
            : i.archetype === "PERSONAL_FEEDBACK" ? t.archetypes.personal
            : t.archetypes.legacy,
          status: i.status,
          startedAt: (i.startedAt ?? i.createdAt).getTime(),
          canRetry: i.status === "FAILED" && i.requestedById === sessionUser.id && !!i.archetype && !i.retry,
          errorMessage: i.status === "FAILED" ? informeErrorText(i.errorMessage, t) ?? t.serverErrors.informeFailed : null,
        }))}
      />
    </div>
  );
}
