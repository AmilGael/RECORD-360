import { getDict } from "@/i18n/server";

export default async function Loading() {
  const { t } = await getDict();
  return (
    <div className="skel page-narrow" role="status" aria-label={t.common.loading}>
      <div className="skel-line w-24 mb-2" />
      <div className="skel-line is-title w-64 mb-4" />
      <div className="skel-block h-20 mb-4" />
      <div className="inbox-list">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="inbox-row">
            <div className="inbox-row-main gap-2">
              <div className="skel-line w-3/4" />
              <div className="skel-line is-half" />
            </div>
            <div className="skel-block w-24 h-8" />
          </div>
        ))}
      </div>
    </div>
  );
}
