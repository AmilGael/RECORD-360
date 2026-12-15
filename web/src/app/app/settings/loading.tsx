import { getDict } from "@/i18n/server";

export default async function Loading() {
  const { t } = await getDict();
  return (
    <div className="skel page-narrow" role="status" aria-label={t.common.loading}>
      <div className="page-head">
        <div className="page-head-copy flex flex-col gap-2">
          <div className="skel-line w-28" />
          <div className="skel-line is-title w-48" />
        </div>
      </div>
      <div className="settings-stack">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="card settings-section flex flex-col gap-3">
            <div className="skel-line w-32" />
            <div className="skel-line w-64" />
            <div className="skel-block h-10" />
            <div className="skel-block w-28 h-9" />
          </div>
        ))}
      </div>
    </div>
  );
}
