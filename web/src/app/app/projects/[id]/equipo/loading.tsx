import { getDict } from "@/i18n/server";

export default async function Loading() {
  const { t } = await getDict();
  return (
    <div className="team-tab skel" role="status" aria-busy="true" aria-label={t.common.loading}>
      <div className="team-tab-col">
        <div className="skel-block h-72 rounded-[var(--radius)]" />
      </div>
      <div className="team-tab-col">
        <div className="skel-block h-36 rounded-[var(--radius)]" />
        <div className="skel-block h-60 rounded-[var(--radius)]" />
        <div className="skel-block h-56 rounded-[var(--radius)]" />
      </div>
    </div>
  );
}
