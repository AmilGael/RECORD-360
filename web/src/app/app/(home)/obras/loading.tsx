import { getDict } from "@/i18n/server";

export default async function Loading() {
  const { t } = await getDict();
  return (
    <div className="skel" role="status" aria-label={t.common.loading}>
      <div className="page-head">
        <div className="page-head-copy flex flex-col gap-2">
          <div className="skel-line w-28" />
          <div className="skel-line is-title w-56" />
        </div>
        <div className="skel-block w-36 h-10" />
      </div>
      <div className="dash-toolbar mt-5">
        <div className="skel-block flex-1 max-w-md h-10" />
        <div className="skel-block w-44 h-10" />
      </div>
      <div className="skel-grid">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="skel-block h-36" />
        ))}
      </div>
    </div>
  );
}
