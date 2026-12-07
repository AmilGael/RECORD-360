import { getDict } from "@/i18n/server";

export default async function Loading() {
  const { t } = await getDict();
  return (
    <div className="skel page-narrow" role="status" aria-label={t.common.loading}>
      <div className="skel-line w-28 mb-2" />
      <div className="skel-line is-title w-52 mb-4" />
      <div className="flex gap-3 mb-4">
        <div className="skel-block w-36 h-10" />
        <div className="skel-block w-32 h-10" />
      </div>
      <div className="skel-block h-24 mb-5" />
      <div className="inbox-list">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="inbox-row">
            <div className="inbox-row-main gap-2">
              <div className="skel-line w-2/3" />
              <div className="skel-line is-half" />
            </div>
            <div className="skel-block w-20 h-8" />
          </div>
        ))}
      </div>
    </div>
  );
}
