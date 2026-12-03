import { getDict } from "@/i18n/server";
import { ForgotPasswordForm } from "./form";

export default async function ForgotPasswordPage() {
  const { t } = await getDict();
  return <ForgotPasswordForm copy={t.forgotPassword} />;
}
