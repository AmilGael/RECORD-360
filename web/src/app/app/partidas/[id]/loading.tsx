import { getDict } from "@/i18n/server";

export default async function Loading() {
  const { t } = await getDict();
  return (
    <div className="partida-detail skel" role="status" aria-label={t.common.loading}>
      <div className="skel-line is-short" />
      <div className="skel-line is-title" />
      <div className="skel-2col mt-3">
        <div className="grid gap-4">
          <div className="skel-block h-44" />
          <div className="skel-block h-52" />
        </div>
        <div className="grid gap-3.5 content-start">
          <div className="skel-block h-40" />
          <div className="skel-block h-56" />
        </div>
      </div>
    </div>
  );
}
