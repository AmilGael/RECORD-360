import { getDict } from "@/i18n/server";

/** The project layout already draws the cover, title and tabs: only the content waits. */
export default async function Loading() {
  const { t } = await getDict();
  return (
    <div className="skel" role="status" aria-busy="true" aria-label={t.common.loading}>
      <div className="skel-grid">
        <div className="skel-block h-36" />
        <div className="skel-block h-36" />
        <div className="skel-block h-36" />
      </div>
    </div>
  );
}
