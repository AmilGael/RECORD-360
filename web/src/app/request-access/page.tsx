import { getDict } from "@/i18n/server";
import { RequestAccessForm } from "./form";

export default async function RequestAccessPage() {
  const { t } = await getDict();
  return <RequestAccessForm copy={t.requestAccess} />;
}
