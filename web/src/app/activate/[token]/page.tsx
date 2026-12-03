import { getDict } from "@/i18n/server";
import { ActivateAccountForm } from "./form";

export default async function ActivatePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { t } = await getDict();
  return <ActivateAccountForm token={token} copy={t.activateAccount} passwords={t.resetPassword} />;
}
