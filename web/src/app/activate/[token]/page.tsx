import { getDict } from "@/i18n/server";
import { AuthShell } from "@/components/auth-shell";
import { ActivateAccountForm } from "./form";

export default async function ActivatePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { lang, t } = await getDict();
  return (
    <AuthShell lang={lang} blackBox={t.common.blackBox}>
      <ActivateAccountForm
        token={token}
        copy={t.activateAccount}
        passwords={t.resetPassword}
        ui={t.ui}
      />
    </AuthShell>
  );
}
