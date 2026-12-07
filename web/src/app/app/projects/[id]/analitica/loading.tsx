import { getDict } from "@/i18n/server";

export default async function Loading() {
  const { t } = await getDict();
  return (
    <div className="analitica-tab skel" role="status" aria-busy="true" aria-label={t.project.analitica.loading}>
      <div className="skel-line w-48 h-7 rounded-full" />
      <div className="skel-kpi-grid">
        <div className="skel-block h-24 rounded-[var(--radius)]" />
        <div className="skel-block h-24 rounded-[var(--radius)]" />
        <div className="skel-block h-24 rounded-[var(--radius)]" />
        <div className="skel-block h-24 rounded-[var(--radius)]" />
      </div>
      <div className="analitica-charts-grid">
        <div className="skel-block h-56 rounded-[var(--radius)] analitica-chart-card is-full p-0" />
        <div className="skel-block h-52 rounded-[var(--radius)]" />
        <div className="skel-block h-52 rounded-[var(--radius)]" />
      </div>
    </div>
  );
}
