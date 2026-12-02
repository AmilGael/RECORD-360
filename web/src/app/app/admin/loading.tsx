import { getDict } from "@/i18n/server";

export default async function Loading() {
  const { t } = await getDict();
  return (
    <div className="skel" role="status" aria-label={t.common.loading}>
      <div className="skel-line is-title" />
      <div className="skel-line is-half" />
      <div className="skel-block" />
      <div className="skel-block" style={{ height: 220 }} />
    </div>
  );
}
