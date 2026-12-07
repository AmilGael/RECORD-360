import { getDict } from "@/i18n/server";
import { SlowLoad } from "@/components/slow-load";

export default async function Loading() {
  const { t } = await getDict();
  return <SlowLoad label={t.project.analitica.loading} slow={t.project.analitica.slow} />;
}
