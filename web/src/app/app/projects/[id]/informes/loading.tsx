import { getDict } from "@/i18n/server";

export default async function Loading() {
  const { t } = await getDict();
  return (
    <div className="tab-stage skel" role="status" aria-busy="true" aria-label={t.informes.loading}>
      <div className="informes-grid">
        <div className="skel-block h-96 rounded-[var(--radius)]" />
        <div className="skel-block h-44 rounded-[var(--radius)]" />
      </div>
      <div className="skel-line w-48 h-6 rounded-[var(--radius-sm)]" />
      <div className="repo-list p-4 flex flex-col gap-3">
        <div className="skel-block h-16 rounded-[var(--radius-sm)]" />
        <div className="skel-block h-16 rounded-[var(--radius-sm)]" />
      </div>
    </div>
  );
}
