import { getDict } from "@/i18n/server";
import { AuthShell } from "@/components/auth-shell";
import { ForgotPasswordForm } from "./form";

export default async function ForgotPasswordPage() {
  const { lang, t } = await getDict();
  return (
    <AuthShell lang={lang} blackBox={t.common.blackBox}>
      <ForgotPasswordForm
        copy={t.forgotPassword}
        backToLogin={t.ui.backToLogin}
        goToHome={t.ui.goToHome}
      />
    </AuthShell>
  );
}
