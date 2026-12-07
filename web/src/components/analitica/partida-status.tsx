"use client";
import { Disclosure } from "@/components/ui/disclosure";

function fill(template: string, count: number) {
  return template.replace("{count}", String(count));
}

export type StatusCounts = { notStarted: number; inProgress: number; concluded: number };

export type StatusRow = StatusCounts & { id: string; name: string };

type StatusT = {
  title: string;
  summary: string;
  viewData: string;
  notStarted: string;
  inProgress: string;
  concludedState: string;
  bloque: string;
};

export function StatusStack({
  notStarted,
  inProgress,
  concluded,
  t,
}: StatusCounts & {
  t: Pick<StatusT, "notStarted" | "inProgress" | "concludedState">;
}) {
  const total = notStarted + inProgress + concluded;
  const segments = [
    { n: concluded, label: t.concludedState, cls: "is-done" },
    { n: inProgress, label: t.inProgress, cls: "is-active" },
    { n: notStarted, label: t.notStarted, cls: "is-idle" },
  ];
  const tooltip = `${t.concludedState}: ${concluded} · ${t.inProgress}: ${inProgress} · ${t.notStarted}: ${notStarted}`;

  return (
    <div className="analitica-status-bar" title={tooltip} aria-hidden="true">
      {total > 0 &&
        segments.map((seg) =>
          seg.n > 0 ? (
            <span
              key={seg.cls}
              className={`analitica-status-seg ${seg.cls}`}
              style={{ width: `${(seg.n / total) * 100}%` }}
              title={`${seg.label}: ${seg.n}`}
            />
          ) : null,
        )}
    </div>
  );
}

export function PartidaStatusChart({ rows, t }: { rows: StatusRow[]; t: StatusT }) {
  const total = rows.reduce((s, r) => s + r.notStarted + r.inProgress + r.concluded, 0);
  const summary = fill(t.summary, total);

  return (
    <section className="analitica-chart-card flex flex-col gap-3">
      <div className="analitica-chart-head m-0">
        <h2>{t.title}</h2>
        <span className="mono text-xs text-[var(--steel)] tabular">{summary}</span>
      </div>

      <div
        role="img"
        aria-labelledby="analitica-status-title analitica-status-desc"
        className="analitica-status-rows"
      >
        <span id="analitica-status-title" hidden>{t.title}</span>
        <span id="analitica-status-desc" hidden>{summary}</span>
        {rows.map((r) => (
          <div key={r.id} className="analitica-status-row">
            <span className="analitica-status-name" title={r.name}>{r.name}</span>
            <StatusStack
              notStarted={r.notStarted}
              inProgress={r.inProgress}
              concluded={r.concluded}
              t={t}
            />
          </div>
        ))}
      </div>

      <ul className="analitica-legend m-0">
        <li><i className="analitica-swatch is-done" aria-hidden="true" />{t.concludedState}</li>
        <li><i className="analitica-swatch is-active" aria-hidden="true" />{t.inProgress}</li>
        <li><i className="analitica-swatch is-idle" aria-hidden="true" />{t.notStarted}</li>
      </ul>

      <div className="mt-auto pt-1">
        <Disclosure title={t.viewData} count={rows.length}>
          <div className="p-3 pt-0">
            <div className="data-table-wrap">
              <table className="dash-table">
                <thead>
                  <tr>
                    <th>{t.bloque}</th>
                    <th>{t.concludedState}</th>
                    <th>{t.inProgress}</th>
                    <th>{t.notStarted}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td data-label={t.bloque}>{r.name}</td>
                      <td data-label={t.concludedState} className="mono tabular">{r.concluded}</td>
                      <td data-label={t.inProgress} className="mono tabular">{r.inProgress}</td>
                      <td data-label={t.notStarted} className="mono tabular">{r.notStarted}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Disclosure>
      </div>
    </section>
  );
}
