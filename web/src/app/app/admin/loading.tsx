import { getDict } from "@/i18n/server";

export default async function Loading() {
  const { t } = await getDict();
  return (
    <div className="skel page-narrow" role="status" aria-label={t.common.loading}>
      <div className="page-head">
        <div className="page-head-copy flex flex-col gap-2">
          <div className="skel-line w-28" />
          <div className="skel-line is-title w-64" />
        </div>
        <div className="skel-block w-44 h-10" />
      </div>
      <div className="skel-block h-16 mb-5" />
      <div className="inbox-list">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="member-card">
            <div className="member-row">
              <div className="skel-block w-9 h-9 rounded-full shrink-0" />
              <div className="flex-1 flex flex-col gap-2">
                <div className="skel-line w-44" />
                <div className="skel-line w-56" />
              </div>
              <div className="skel-block w-24 h-6" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
