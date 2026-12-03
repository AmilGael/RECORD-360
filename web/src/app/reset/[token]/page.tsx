import { getDict } from "@/i18n/server";
import { ResetPasswordForm } from "./form";

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { t } = await getDict();
  return <ResetPasswordForm token={token} copy={t.resetPassword} />;
}
