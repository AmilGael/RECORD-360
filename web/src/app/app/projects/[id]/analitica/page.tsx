import { Suspense, type ComponentProps } from "react";
import { notFound, redirect } from "next/navigation";
import { requireFreshSession } from "@/lib/auth/session";
import { getDict } from "@/i18n/server";
import { loadProject } from "@/lib/project/load";
import { projectProgress } from "@/lib/project/progress";
import { getProjectAnalytics } from "@/lib/analytics/project";
import { getProjectPace } from "@/lib/progress/history";
import { loadHeadlineCounts } from "@/lib/analytics/kpis";
import { AnaliticaTab } from "@/components/analitica-tab";
import { SlowLoad } from "@/components/slow-load";
import { UpdatedAgo } from "@/components/updated-ago";
import type { Role } from "@prisma/client";
import type { Lang } from "@/i18n/dictionaries";

export default async function AnaliticaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sessionUser = await requireFreshSession().catch(() => redirect("/login"));
  const { lang, t } = await getDict();
  const P = t.project;

  // Same 404 for a missing id and another tenant's id.
  const project = await loadProject(id, sessionUser.id, sessionUser.companyId, sessionUser.role);
  if (!project) notFound();

  const allPartidas = [...project.segments.flatMap((s) => s.partidas), ...project.partidas];
  const avg = projectProgress(allPartidas);

  const nowMs = Date.now();
  const counts = await loadHeadlineCounts(id, new Date(nowMs));

  // Concluded means completedAt, the same rule as the status query. The loaded
  // partidas already carry it, so this tile does not wait on the charts.
  const concludedCount = allPartidas.filter((p) => p.completedAt != null).length;
  const analiticaBloques = project.segments.map((s) => ({
    id: s.id, name: s.name, progress: projectProgress(s.partidas), closedAt: s.closedAt,
    partidas: s.partidas.map((p) => ({ id: p.id, name: p.name, progressPct: p.progressPct, completed: p.completedAt != null })),
  }));
  const analiticaUngrouped = project.partidas.map((p) => ({ id: p.id, name: p.name, progressPct: p.progressPct, completed: p.completedAt != null }));
  const labels = {
    ...P.analitica,
    general: P.analiticaGeneral,
    byBloque: P.analiticaByBloque,
    openChanges: P.analiticaOpenChanges,
    overdue: P.analiticaOverdue,
    partidasWord: P.partidasWord,
    noBloques: P.analiticaNoBloques,
    ungrouped: P.ungrouped,
    aging7: P.aging7,
    aging14: P.aging14,
    noActivity: P.noActivity,
    blockClosed: t.lifecycle.blockClosed,
    severityImportant: t.requests.severityImportant,
    severityCritical: t.requests.severityCritical,
    viewDataTable: t.ui.viewDataTable,
  };

  return (
    <>
      <AnaliticaTab
        section="summary"
        projectId={project.id}
        lang={lang}
        updated={<UpdatedAgo generatedAt={nowMs} justNow={P.analitica.updatedJustNow} minutes={P.analitica.updatedMinutes} />}
        general={{
          progress: avg,
          concluded: concludedCount,
          partidas: allPartidas.length,
          openCambios: counts.openCambios,
          criticalAlerts: counts.criticalAlerts,
          overdueReminders: counts.overdueReminders,
          last7Days: 0,
          photoPct: 0,
        }}
        bloques={analiticaBloques}
        ungrouped={analiticaUngrouped}
        analytics={null}
        t={labels}
      />
      <Suspense fallback={<SlowLoad label={P.analitica.loading} slow={P.analitica.slow} />}>
        <AnaliticaDetail
          sessionUser={sessionUser}
          projectId={project.id}
          lang={lang}
          bloques={analiticaBloques}
          ungrouped={analiticaUngrouped}
          t={labels}
        />
      </Suspense>
    </>
  );
}

async function AnaliticaDetail({
  sessionUser, projectId, lang, bloques, ungrouped, t,
}: {
  sessionUser: { id: string; companyId: string; role: Role };
  projectId: string;
  lang: Lang;
  bloques: { id: string; name: string; progress: number; closedAt: Date | null; partidas: { id: string; name: string; progressPct: number; completed: boolean }[] }[];
  ungrouped: { id: string; name: string; progressPct: number; completed: boolean }[];
  t: ComponentProps<typeof AnaliticaTab>["t"];
}) {
  const now = new Date();
  const [analytics, pace] = await Promise.all([
    getProjectAnalytics(sessionUser, projectId, { now }),
    getProjectPace(sessionUser, projectId, { now }),
  ]);
  if (!analytics) return null;
  return (
    <AnaliticaTab
      section="detail"
      projectId={projectId}
      lang={lang}
      general={{
        progress: 0,
        concluded: 0,
        partidas: 0,
        openCambios: 0,
        criticalAlerts: 0,
        overdueReminders: 0,
        last7Days: analytics.weekly.last7Days,
        photoPct: analytics.photo.overall.pct,
      }}
      bloques={bloques}
      ungrouped={ungrouped}
      analytics={analytics}
      pace={pace}
      t={t}
    />
  );
}
