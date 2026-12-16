import { getDict } from "@/i18n/server";

export default async function Loading() {
  const { t } = await getDict();
  return (
    <div className="skel" role="status" aria-label={t.common.loading}>
      <div className="page-head">
        <div className="page-head-copy flex flex-col gap-2">
          <div className="skel-line w-28" />
          <div className="skel-line is-title w-64" />
        </div>
        <div className="skel-block w-48 h-10" />
      </div>
      <div className="skel-grid mt-5">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="skel-block h-24" />
        ))}
      </div>
      <div className="skel-grid mt-5">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="skel-block h-40" />
        ))}
      </div>
    </div>
  );
}
