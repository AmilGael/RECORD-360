"use client";
import { useState } from "react";
import type { WeekCount } from "@/lib/analytics/project";
import { formatWeekLabel } from "@/lib/analytics/weeks";
import type { Lang } from "@/i18n/dictionaries";
import { Disclosure } from "@/components/ui/disclosure";

function fill(template: string, count: number) {
  return template.replace("{count}", String(count));
}

export function WeeklyActivityChart({
  weeks,
  lang,
  t,
}: {
  weeks: WeekCount[];
  lang: Lang;
  t: { title: string; summary: string; viewData: string; week: string; count: string };
}) {
  const [activeWeek, setActiveWeek] = useState<string | null>(null);
  const total = weeks.reduce((s, w) => s + w.n, 0);
  const max = Math.max(...weeks.map((w) => w.n), 1);
  const summary = fill(t.summary, total);
  const active = weeks.find((w) => w.week === activeWeek) ?? null;

  return (
    <section className="analitica-chart-card is-full">
      <div className="analitica-chart-head">
        <h2>{t.title}</h2>
        <span className="mono text-xs text-[var(--steel)] tabular" aria-live="polite">
          {active ? `${formatWeekLabel(active.week, lang)} · ${active.n} ${t.count.toLowerCase()}` : summary}
        </span>
      </div>

      <div role="img" aria-labelledby="analitica-weekly-title analitica-weekly-desc">
        <span id="analitica-weekly-title" hidden>{t.title}</span>
        <span id="analitica-weekly-desc" hidden>{summary}</span>

        <div className="analitica-bar-chart" onMouseLeave={() => setActiveWeek(null)}>
          {weeks.map((w) => {
            const label = formatWeekLabel(w.week, lang);
            const pct = w.n === 0 ? 0 : Math.max(8, Math.round((w.n / max) * 100));
            return (
              <div
                key={w.week}
                className="analitica-bar-col"
                title={`${label}: ${w.n}`}
                onMouseEnter={() => setActiveWeek(w.week)}
                onClick={() => setActiveWeek((prev) => (prev === w.week ? null : w.week))}
              >
                <span
                  className={`analitica-bar-fill${w.n === 0 ? " is-zero" : ""}`}
                  style={{ height: w.n === 0 ? "3px" : `${pct}%` }}
                >
                  {w.n > 0 && <span className="analitica-bar-val">{w.n}</span>}
                </span>
              </div>
            );
          })}
        </div>

        <div className="analitica-weekly-labels" aria-hidden="true">
          {weeks.map((w) => (
            <span key={w.week}>{formatWeekLabel(w.week, lang)}</span>
          ))}
        </div>
      </div>

      <div className="mt-4">
        <Disclosure title={t.viewData} count={weeks.length}>
          <div className="p-3 pt-0">
            <div className="data-table-wrap">
              <table className="dash-table">
                <thead>
                  <tr>
                    <th>{t.week}</th>
                    <th>{t.count}</th>
                  </tr>
                </thead>
                <tbody>
                  {weeks.map((w) => (
                    <tr key={w.week}>
                      <td data-label={t.week}>{formatWeekLabel(w.week, lang)}</td>
                      <td data-label={t.count} className="mono tabular">{w.n}</td>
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
