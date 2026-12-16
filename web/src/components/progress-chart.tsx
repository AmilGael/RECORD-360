import type { Lang } from "@/i18n/dictionaries";
import { formatCalendarDay, formatDate } from "@/lib/format/datetime";
import { formatSigned } from "@/lib/progress/pace";

export type ProgressChartCopy = {
  title: string;
  empty: string;
  since: string;
  paceDay: string;
  paceWeek: string;
  lastChange: string;
  lastChangeOne: string;
  lastChangeToday: string;
  viewData: string;
  day: string;
  percent: string;
  concluded: string;
  paceNone: string;
};

type Point = { at: string; pct: number };
type PaceLabel = { rounded: number; unit: "day" | "week" } | null;
type ChangeLabel = { delta: number; days: number } | null;

export function paceSentence(pace: PaceLabel, t: Pick<ProgressChartCopy, "paceDay" | "paceWeek" | "paceNone">): string {
  if (!pace) return t.paceNone;
  const template = pace.unit === "day" ? t.paceDay : t.paceWeek;
  return template.replace("{delta}", formatSigned(pace.rounded));
}

export function lastChangeSentence(
  change: ChangeLabel,
  t: Pick<ProgressChartCopy, "lastChange" | "lastChangeOne" | "lastChangeToday">,
): string | null {
  if (!change) return null;
  const delta = formatSigned(change.delta);
  if (change.days <= 0) return t.lastChangeToday.replace("{delta}", delta);
  if (change.days === 1) return t.lastChangeOne.replace("{delta}", delta);
  return t.lastChange.replace("{delta}", delta).replace("{days}", String(change.days));
}

function stepPath(points: Point[]): string {
  const times = points.map((point) => new Date(point.at).getTime());
  const t0 = times[0];
  const t1 = times[times.length - 1];
  const span = Math.max(t1 - t0, 1);
  const x = (time: number) => 8 + ((time - t0) / span) * 304;
  const y = (pct: number) => 88 - (Math.min(100, Math.max(0, pct)) / 100) * 80;
  const commands = [`M ${x(times[0])} ${y(points[0].pct)}`];
  for (let i = 1; i < points.length; i++) {
    commands.push(`L ${x(times[i])} ${y(points[i - 1].pct)} L ${x(times[i])} ${y(points[i].pct)}`);
  }
  if (points.length === 1) commands.push(`L 312 ${y(points[0].pct)}`);
  return commands.join(" ");
}

/**
 * Step chart with no hooks, so the partida page (server) and the panel (client)
 * render the same SVG. Labels stay HTML: SVG text scales with the viewBox and
 * becomes unreadable on a phone.
 */
export function ProgressChart({
  points, pace, lastChange: change, since, concluded, lang, t,
}: {
  points: Point[];
  pace: PaceLabel;
  lastChange: ChangeLabel;
  since: string | null;
  concluded: boolean;
  lang: Lang;
  t: ProgressChartCopy;
}) {
  if (points.length === 0) {
    return (
      <section className="progress-chart">
        <h3 className="kicker">{t.title}</h3>
        <p className="text-steel text-sm m-0">{t.empty}</p>
      </section>
    );
  }

  const summary = paceSentence(pace, t);
  const changeLine = lastChangeSentence(change, t);
  const caption = since ? t.since.replace("{date}", formatCalendarDay(since, lang)) : null;

  return (
    <section className="progress-chart">
      <div className="progress-chart-head">
        <h3 className="kicker m-0">{t.title}</h3>
        <p className="progress-chart-summary">{summary}</p>
      </div>
      {caption && <p className="progress-chart-since">{caption}</p>}
      {changeLine && <p className="progress-chart-since">{changeLine}</p>}
      {concluded && (
        <p className="progress-chart-since">
          <i className="analitica-swatch is-done" aria-hidden="true" />
          {t.concluded}
        </p>
      )}
      <div role="img" aria-label={`${t.title}. ${summary}`}>
        <svg viewBox="0 0 320 96" className="progress-chart-svg" aria-hidden="true">
          <path
            d={stepPath(points)}
            className={`progress-chart-line${concluded ? " is-done" : ""}`}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>
      <details className="analitica-data">
        <summary>{t.viewData}</summary>
        <div className="data-table-wrap">
          <table className="dash-table">
            <thead>
              <tr>
                <th>{t.day}</th>
                <th>{t.percent}</th>
              </tr>
            </thead>
            <tbody>
              {points.map((point, i) => (
                <tr key={`${point.at}-${i}`}>
                  <td data-label={t.day}>{formatDate(new Date(point.at), lang)}</td>
                  <td data-label={t.percent} className="mono tabular">{point.pct}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
