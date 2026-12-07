import { getDict } from "@/i18n/server";
import { AuthShell } from "@/components/auth-shell";
import { RequestAccessForm } from "./form";

export default async function RequestAccessPage() {
  const { lang, t } = await getDict();
  return (
    <AuthShell lang={lang} blackBox={t.common.blackBox} wide>
      <RequestAccessForm
        copy={t.requestAccess}
        optionalLabel={t.common.optional}
        backToLogin={t.ui.backToLogin}
        goToHome={t.ui.goToHome}
      />
    </AuthShell>
  );
}
