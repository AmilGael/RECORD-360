"use client";
import type { AuthorCount } from "@/lib/analytics/project";
import { Disclosure } from "@/components/ui/disclosure";

function fill(template: string, count: number) {
  return template.replace("{count}", String(count));
}

export function EntriesByAuthorChart({
  rows,
  t,
}: {
  rows: AuthorCount[];
  t: {
    title: string;
    summary: string;
    viewData: string;
    empty: string;
    person: string;
    count: string;
    unnamed: string;
    others: string;
  };
}) {
  const total = rows.reduce((s, r) => s + r.n, 0);
  const summary = fill(t.summary, total);
  const max = Math.max(...rows.map((r) => r.n), 1);

  return (
    <section className="analitica-chart-card flex flex-col gap-3">
      <div className="analitica-chart-head m-0">
        <h2>{t.title}</h2>
        <span className="mono text-xs text-[var(--steel)] tabular">{summary}</span>
      </div>

      {rows.length === 0 ? (
        <p className="text-steel text-sm m-0">{t.empty}</p>
      ) : (
        <>
          <div
            role="img"
            aria-labelledby="analitica-authors-title analitica-authors-desc"
            className="analitica-author-rows"
          >
            <span id="analitica-authors-title" hidden>{t.title}</span>
            <span id="analitica-authors-desc" hidden>{summary}</span>
            {rows.map((r) => {
              const name = r.isOthers ? t.others : (r.name ?? t.unnamed);
              return (
                <div key={r.authorId} className="analitica-author-row">
                  <span className="analitica-author-name" title={name}>{name}</span>
                  <span className="analitica-author-track" aria-hidden="true">
                    <i style={{ width: `${(r.n / max) * 100}%` }} />
                  </span>
                  <span className="analitica-author-count">{r.n}</span>
                </div>
              );
            })}
          </div>

          <div className="mt-auto pt-1">
            <Disclosure title={t.viewData} count={rows.length}>
              <div className="p-3 pt-0">
                <div className="data-table-wrap">
                  <table className="dash-table">
                    <thead>
                      <tr>
                        <th>{t.person}</th>
                        <th>{t.count}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.authorId}>
                          <td data-label={t.person}>{r.isOthers ? t.others : (r.name ?? t.unnamed)}</td>
                          <td data-label={t.count} className="mono tabular">{r.n}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </Disclosure>
          </div>
        </>
      )}
    </section>
  );
}
