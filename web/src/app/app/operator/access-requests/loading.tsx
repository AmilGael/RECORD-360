import { getDict } from "@/i18n/server";

export default async function Loading() {
  const { t } = await getDict();
  return (
    <div className="skel page-narrow" role="status" aria-label={t.common.loading}>
      <div className="page-head">
        <div className="page-head-copy flex flex-col gap-2">
          <div className="skel-line w-24" />
          <div className="skel-line is-title w-60" />
        </div>
      </div>
      <div className="inbox-list">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="inbox-row">
            <div className="inbox-row-main gap-2">
              <div className="skel-line w-56" />
              <div className="skel-line w-72" />
              <div className="skel-line w-36" />
            </div>
            <div className="inbox-row-actions">
              <div className="skel-block w-20 h-8" />
              <div className="skel-block w-20 h-8" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
