// WS6 (analytics neutralization): progress bars/indicators use ONE neutral
// accent color. `healthLevel`-derived red/yellow/green dots and phase labels
// are gone from every progress row — green is reserved for a partida that is
// actually concluded (lifecycle state), never inferred from hitting 100% by
// itself, and yellow/red are reserved for request severity elsewhere in the
// app (see cambios-list / cambios detail).
import type { ReactNode } from "react";
import Link from "next/link";
import { BloqueLabel } from "@/components/bloque-label";
import { EntriesByAuthorChart } from "@/components/analitica/entries-by-author";
import { PartidaStatusChart, StatusStack } from "@/components/analitica/partida-status";
import { WeeklyActivityChart } from "@/components/analitica/weekly-activity";
import { Disclosure } from "@/components/ui/disclosure";
import type { AuthorCount, OpenAlert, ProjectAnalytics } from "@/lib/analytics/project";
import { formatTimestamp } from "@/lib/format/datetime";
import { bloqueAging } from "@/lib/partida/aging";
import { projectProgress } from "@/lib/project/progress";
import { projectTabHref } from "@/lib/project/tabs";
import type { Dict, Lang } from "@/i18n/dictionaries";

type PRow = { id: string; name: string; progressPct: number; completed?: boolean };
type BRow = {
  id: string;
  name: string;
  progress: number;
  closedAt: Date | string | null;
  partidas: PRow[];
};
type AnaliticaT = Dict["project"]["analitica"] & {
  general: string;
  byBloque: string;
  openChanges: string;
  overdue: string;
  partidasWord: string;
  noBloques: string;
  ungrouped: string;
  aging7: string;
  aging14: string;
  noActivity: string;
  blockClosed: string;
  severityImportant: string;
  severityCritical: string;
  viewDataTable?: string;
};

const VISIBLE_PARTIDAS = 8;

function fill(template: string, count: number) {
  return template.replace("{count}", String(count));
}

// `done` is passed explicitly rather than derived from `pct >= 100` — an
// aggregate (project-wide or per-bloque average) can only ever show the
// neutral accent, even at 100%, because "done" only has meaning for a single
// concluded partida (Partida.completedAt != null), not for an average.
function Bar({ pct, done }: { pct: number; done: boolean }) {
  return (
    <div className="progress-track flex-1 min-w-20">
      <div className={`progress-fill${done ? " is-done" : ""}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Row({
  name,
  href,
  pct,
  sub,
  done,
}: {
  name: string;
  href?: string;
  pct: number;
  sub?: string;
  done?: boolean;
  small?: boolean;
}) {
  return (
    <div className="analitica-row">
      <span className="analitica-row-name">
        {href ? (
          <Link href={href} className="analitica-partida-link">
            {name}
          </Link>
        ) : (
          name
        )}
        {sub ? <span className="text-steel"> · {sub}</span> : null}
      </span>
      <Bar pct={pct} done={Boolean(done)} />
      <span className="analitica-pct mono tabular">{pct}%</span>
    </div>
  );
}

function bySegment<T extends { segmentId: string | null }>(rows: T[], segmentId: string | null): T | undefined {
  return rows.find((r) => r.segmentId === segmentId);
}

function PartidaList({ partidas, t }: { partidas: PRow[]; t: AnaliticaT }) {
  const visible = partidas.slice(0, VISIBLE_PARTIDAS);
  const rest = partidas.slice(VISIBLE_PARTIDAS);
  return (
    <div className="analitica-partida-list">
      {visible.map((p) => (
        <Row
          key={p.id}
          name={p.name}
          href={`/app/partidas/${p.id}`}
          pct={p.progressPct}
          done={p.completed}
        />
      ))}
      {rest.length > 0 && (
        <div className="mt-1">
          <Disclosure title={fill(t.viewPartidas, partidas.length)} count={rest.length}>
            <div className="analitica-partida-list p-3 pt-2">
              {rest.map((p) => (
                <Row
                  key={p.id}
                  name={p.name}
                  href={`/app/partidas/${p.id}`}
                  pct={p.progressPct}
                  done={p.completed}
                />
              ))}
            </div>
          </Disclosure>
        </div>
      )}
    </div>
  );
}

export function formatPhotoCoverage(
  share: { total: number; pct: number } | undefined,
  emptyLabel: string,
): string {
  if (!share || share.total === 0) return emptyLabel;
  return `${share.pct}%`;
}

function BloquePlate({
  index,
  href,
  name,
  progress,
  closed,
  partidas,
  status,
  lastAt,
  photoPct,
  t,
  lang,
}: {
  index: number;
  href?: string;
  name: string;
  progress: number;
  closed: boolean;
  partidas: PRow[];
  status: { notStarted: number; inProgress: number; concluded: number };
  lastAt: Date | null;
  photoPct: number | null;
  t: AnaliticaT;
  lang: Lang;
}) {
  const aging = bloqueAging(lastAt?.toISOString() ?? null, { closed, partidas });
  const label = <BloqueLabel name={name} closed={closed} closedLabel={t.blockClosed} />;

  return (
    <article className="analitica-bloque-card">
      <div className="analitica-bloque-body">
        <div className="analitica-bloque-head">
          <div className="flex items-center gap-3 min-w-0">
            <span className="mono text-xs text-[var(--steel)] font-semibold tabular" aria-hidden="true">
              {String(index).padStart(2, "0")}
            </span>
            {href ? (
              <Link href={href} className="analitica-bloque-link">
                {label}
              </Link>
            ) : (
              <span className="analitica-bloque-link">{label}</span>
            )}
          </div>
          <div className="repo-meta m-0">
            <span>{partidas.length} {t.partidasWord}</span>
            <span className="sep">·</span>
            <span className="progress-label tabular">{progress}%</span>
            <span className="sep">·</span>
            <span>
              {photoPct === null
                ? `${t.photoCoverage}: ${t.photoNoEntries}`
                : `${t.photoCoverage} ${photoPct}%`}
            </span>
          </div>
        </div>

        <StatusStack
          notStarted={status.notStarted}
          inProgress={status.inProgress}
          concluded={status.concluded}
          t={t}
        />

        <div className="analitica-bloque-activity">
          <span className="mono">
            {t.lastActivity}: {lastAt ? formatTimestamp(lastAt, lang) : t.noActivity}
          </span>
          {aging && (
            <span className={`aging-mark is-${aging}`}>{aging === "14" ? t.aging14 : t.aging7}</span>
          )}
        </div>

        <PartidaList partidas={partidas} t={t} />
      </div>
      <span className="plate-band-track" aria-hidden="true" />
      <span className="plate-band" style={{ width: `${progress}%` }} aria-hidden="true" />
    </article>
  );
}

export function AnaliticaTab({
  projectId,
  general,
  bloques,
  ungrouped,
  analytics,
  lang,
  t,
  section = "all",
  updated,
}: {
  projectId: string;
  general: {
    progress: number;
    concluded: number;
    partidas: number;
    openCambios: number;
    criticalAlerts: number;
    overdueReminders: number;
    last7Days: number;
    photoPct: number;
  };
  bloques: BRow[];
  ungrouped: PRow[];
  analytics: ProjectAnalytics | null;
  lang: Lang;
  t: AnaliticaT;
  /** summary paints the first tiles. detail streams the charts. */
  section?: "summary" | "detail" | "all";
  updated?: ReactNode;
}) {
  const viewDataLabel = t.viewDataTable ?? t.viewData;
  const statusRows: { id: string; name: string; notStarted: number; inProgress: number; concluded: number }[] = !analytics
    ? []
    : [
        ...bloques.map((b) => {
          const s = bySegment(analytics.status, b.id);
          return {
            id: b.id,
            name: b.name,
            notStarted: s?.notStarted ?? 0,
            inProgress: s?.inProgress ?? 0,
            concluded: s?.concluded ?? 0,
          };
        }),
        ...(ungrouped.length > 0
          ? [
              {
                id: "sin-bloque",
                name: t.ungrouped,
                ...(bySegment(analytics.status, null) ?? { notStarted: 0, inProgress: 0, concluded: 0 }),
              },
            ]
          : []),
      ];

  const headline = section !== "detail" && (
    <>
      {updated && <div className="analitica-header-bar">{updated}</div>}
      <div className="analitica-cards">
        <div className="analitica-card">
          <strong>{general.progress}%</strong>
          <span>{t.general}</span>
        </div>
        <div className="analitica-card">
          <strong>{general.concluded} / {general.partidas}</strong>
          <span>{t.concluded}</span>
        </div>
        <div className="analitica-card">
          <strong>{general.openCambios}</strong>
          <span>{t.openChanges}</span>
          {general.criticalAlerts > 0 && (
            <span className="analitica-card-alert">
              {general.criticalAlerts}{" "}
              {general.criticalAlerts === 1 ? t.criticalAlertOne : t.criticalAlerts}
            </span>
          )}
        </div>
        <div className="analitica-card">
          <strong>{general.overdueReminders}</strong>
          <span>{t.overdue}</span>
        </div>
      </div>
    </>
  );

  const detail = section !== "summary" && analytics && (
    <>
      <div className="analitica-cards">
        <div className="analitica-card">
          <strong>{general.last7Days}</strong>
          <span>{t.last7Days}</span>
        </div>
        <div className="analitica-card">
          <strong>{formatPhotoCoverage(analytics.photo.overall, t.photoNoEntries)}</strong>
          <span>{t.photoCoverage}</span>
        </div>
      </div>

      <div className="analitica-charts-grid">
        <WeeklyActivityChart
          weeks={analytics.weekly.weeks}
          lang={lang}
          t={{
            title: t.weeklyTitle,
            summary: t.weeklySummary,
            viewData: viewDataLabel,
            week: t.week,
            count: t.count,
          }}
        />

        {statusRows.length > 0 && (
          <PartidaStatusChart
            rows={statusRows}
            t={{
              title: t.statusTitle,
              summary: t.statusSummary,
              viewData: viewDataLabel,
              notStarted: t.notStarted,
              inProgress: t.inProgress,
              concludedState: t.concludedState,
              bloque: t.bloque,
            }}
          />
        )}

        <EntriesByAuthorChart
          rows={analytics.authors as AuthorCount[]}
          t={{
            title: t.authorsTitle,
            summary: t.authorsSummary,
            viewData: viewDataLabel,
            empty: t.authorsEmpty,
            person: t.person,
            count: t.count,
            unnamed: t.unnamed,
            others: t.others,
          }}
        />
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="kicker m-0">{t.byBloque}</h2>
        {bloques.length === 0 && ungrouped.length === 0 && (
          <p className="text-steel text-sm m-0">{t.noBloques}</p>
        )}
        {bloques.map((b, i) => {
          const status = bySegment(analytics.status, b.id) ?? { notStarted: 0, inProgress: 0, concluded: 0 };
          const last = bySegment(analytics.lastActivity, b.id)?.lastAt ?? null;
          const photo = bySegment(analytics.photo.byBloque, b.id);
          return (
            <BloquePlate
              key={b.id}
              index={i + 1}
              href={projectTabHref(projectId, "partidas", { block: b.id })}
              name={b.name}
              progress={b.progress}
              closed={Boolean(b.closedAt)}
              partidas={b.partidas}
              status={status}
              lastAt={last}
              photoPct={photo && photo.total > 0 ? photo.pct : null}
              t={t}
              lang={lang}
            />
          );
        })}
        {ungrouped.length > 0 && (() => {
          const ungroupedPhoto = bySegment(analytics.photo.byBloque, null);
          return (
            <BloquePlate
              index={bloques.length + 1}
              name={t.ungrouped}
              progress={projectProgress(ungrouped)}
              closed={false}
              partidas={ungrouped}
              status={bySegment(analytics.status, null) ?? { notStarted: 0, inProgress: 0, concluded: 0 }}
              lastAt={bySegment(analytics.lastActivity, null)?.lastAt ?? null}
              photoPct={ungroupedPhoto && ungroupedPhoto.total > 0 ? ungroupedPhoto.pct : null}
              t={t}
              lang={lang}
            />
          );
        })()}
      </section>

      <section className="analitica-alerts flex flex-col gap-2.5 m-0">
        <h2 className="kicker m-0">{t.alertsTitle}</h2>
        {analytics.requests.openAlerts.length === 0 ? (
          <p className="text-steel text-sm m-0">{t.alertsEmpty}</p>
        ) : (
          <div className="data-table-wrap">
            <table className="dash-table">
              <thead>
                <tr>
                  <th>{t.code}</th>
                  <th>{t.title}</th>
                  <th>{t.severity}</th>
                  <th>{t.daysOpen}</th>
                </tr>
              </thead>
              <tbody>
                {analytics.requests.openAlerts.map((a: OpenAlert) => (
                  <tr key={a.id}>
                    <td data-label={t.code} className="mono">
                      <Link href={`/app/projects/${projectId}/cambios/${a.id}`}>{a.code}</Link>
                    </td>
                    <td data-label={t.title}>
                      <Link href={`/app/projects/${projectId}/cambios/${a.id}`}>{a.title}</Link>
                    </td>
                    <td data-label={t.severity}>
                      <span className={`severity-chip ${a.severity === "CRITICAL" ? "is-critical" : "is-important"}`}>
                        <span className="severity-dot" aria-hidden="true" />
                        {a.severity === "CRITICAL" ? t.severityCritical : t.severityImportant}
                      </span>
                    </td>
                    <td data-label={t.daysOpen} className="mono tabular">{a.daysOpen}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );

  return (
    <div className="analitica-tab">
      {headline}
      {detail}
    </div>
  );
}
