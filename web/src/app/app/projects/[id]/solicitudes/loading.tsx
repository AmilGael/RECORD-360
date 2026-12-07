import { getDict } from "@/i18n/server";

export default async function Loading() {
  const { t } = await getDict();
  return (
    <div className="tab-stage skel" role="status" aria-busy="true" aria-label={t.common.loading}>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="skel-line w-72 h-10 rounded-[var(--radius-sm)]" />
        <div className="skel-line w-56 h-10 rounded-[var(--radius-sm)]" />
        <div className="skel-line w-36 h-10 rounded-[var(--radius-sm)]" />
      </div>
      <div className="repo-list p-4 flex flex-col gap-3">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="skel-block h-20 rounded-[var(--radius-sm)]" />
        ))}
      </div>
    </div>
  );
}
