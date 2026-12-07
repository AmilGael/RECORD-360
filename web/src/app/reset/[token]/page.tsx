import { getDict } from "@/i18n/server";
import { AuthShell } from "@/components/auth-shell";
import { ResetPasswordForm } from "./form";

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { lang, t } = await getDict();
  return (
    <AuthShell lang={lang} blackBox={t.common.blackBox}>
      <ResetPasswordForm token={token} copy={t.resetPassword} ui={t.ui} />
    </AuthShell>
  );
}
