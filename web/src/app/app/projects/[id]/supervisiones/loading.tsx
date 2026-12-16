import { getDict } from "@/i18n/server";

export default async function Loading() {
  const { t } = await getDict();
  return (
    <div className="tab-stage skel" role="status" aria-busy="true" aria-label={t.common.loading}>
      <div className="skel-line w-64 h-10 rounded-[var(--radius-sm)]" />
      <div className="skel-block h-24 rounded-[var(--radius)]" />
      <div className="skel-block h-24 rounded-[var(--radius)]" />
    </div>
  );
}
