import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { getDict } from "@/i18n/server";
import { requireFreshSession } from "@/lib/auth/session";
import { roleLabel } from "@/lib/format/role";
import { signOutAction } from "@/app/actions/session";
import { BackButton } from "@/components/back-button";
import { LogOut } from "@/components/icons";
import { SignOutForm } from "@/components/sign-out-form";
import { LanguageSwitcher } from "@/components/language-switcher";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { CompanySealCard } from "@/components/settings/company-seal-card";
import { ChangePasswordForm } from "@/components/settings/change-password-form";
import { NotificationPrefsForm } from "@/components/settings/notification-prefs-form";
import { OwnProfileForm, OwnSignatureForm } from "@/components/settings/own-profile-form";

export default async function SettingsPage() {
  const actor = await requireFreshSession().catch(() => redirect("/login"));
  const { lang, t } = await getDict();
  const S = t.settings;
  const A = t.admin;
  const theme = (await cookies()).get("r360_theme")?.value === "light" ? "light" : "dark";

  const user = await prisma.user.findUniqueOrThrow({
    where: { id: actor.id },
    select: {
      name: true,
      email: true,
      phone: true,
      photoKey: true,
      signatureKey: true,
      role: true,
      mutedEventKeys: true,
      company: { select: { name: true, sealKey: true } },
    },
  });

  const isAdmin = user.role === "ADMIN";
  const fileLabels = { invalidFormat: A.invalidFormat, fileTooLarge: A.fileTooLarge, chooseFile: A.chooseFile };
  const saveLabels = { save: S.save, saving: S.saving, savedChanges: t.ui.savedChanges };

  return (
    <div className="reveal page-narrow">
      <BackButton fallbackHref="/app" labels={{ label: t.nav.back, aria: t.nav.backAria }} />

      <header className="page-head">
        <div className="page-head-copy">
          <div className="kicker">{S.kicker}</div>
          <div className="page-head-title">
            <h1 className="h-lg">{S.title}</h1>
          </div>
        </div>
      </header>

      <div className="settings-stack">
        <section id="perfil" className="card settings-section" aria-labelledby="perfil-title">
          <div className="settings-section-head">
            <h2 id="perfil-title">{S.profileTitle}</h2>
            <p>{S.profileHint}</p>
          </div>
          <dl className="settings-facts">
            <dt>{S.profileEmail}</dt>
            <dd>
              {user.email}
              <span className="block text-[0.75rem] text-[var(--steel)]">{S.profileEmailHint}</span>
            </dd>
            <dt>{S.profileRole}</dt>
            <dd>{roleLabel(user.role, lang)}</dd>
            <dt>{S.profileCompany}</dt>
            <dd>{user.company.name}</dd>
          </dl>
          <OwnProfileForm
            name={user.name}
            phone={user.phone}
            photoUrl={user.photoKey ? `/api/media/${user.photoKey}` : null}
            labels={{
              ...fileLabels,
              ...saveLabels,
              name: S.profileName,
              phone: A.phone,
              phoneHint: t.common.phoneHint,
              photo: A.photo,
              photoHint: A.photoHint,
              currentPhoto: A.currentPhoto,
              newPhotoPreview: A.newPhotoPreview,
            }}
          />
        </section>

        <section id="firma" className="card settings-section" aria-labelledby="firma-title">
          <div className="settings-section-head">
            <h2 id="firma-title">{S.firmaTitle}</h2>
            <p>{S.firmaHint}</p>
          </div>
          <p className="mono text-[0.8125rem] m-0 mb-3.5" role="status">
            {user.signatureKey ? S.firmaOnFile : S.firmaMissing}
          </p>
          <OwnSignatureForm
            signatureUrl={user.signatureKey ? `/api/media/${user.signatureKey}` : null}
            labels={{
              ...fileLabels,
              ...saveLabels,
              signature: S.firmaUpload,
              signatureHint: A.signatureHint,
              currentSignature: A.currentSignature,
              newSignaturePreview: A.newSignaturePreview,
            }}
          />
        </section>

        <section id="preferencias" className="card settings-section" aria-labelledby="preferencias-title">
          <div className="settings-section-head">
            <h2 id="preferencias-title">{S.preferencesTitle}</h2>
            <p>{S.preferencesHint}</p>
          </div>
          <div className="settings-pref-row">
            <span className="text-sm">{S.preferencesTheme}</span>
            <ThemeSwitcher initialTheme={theme} labels={{ light: t.sidebar.light, dark: t.sidebar.dark }} />
          </div>
          <div className="settings-pref-row">
            <span className="text-sm">{S.preferencesLanguage}</span>
            <LanguageSwitcher current={lang} label={S.preferencesLanguage} />
          </div>
        </section>

        <section id="notificaciones" className="card settings-section" aria-labelledby="notificaciones-title">
          <div className="settings-section-head">
            <h2 id="notificaciones-title">{S.notificationsTitle}</h2>
          </div>
          <NotificationPrefsForm
            muted={user.mutedEventKeys}
            labels={{
              intro: S.notificationsIntro,
              always: S.notificationsAlways,
              groupLabel: S.notificationsGroupLabel,
              save: S.notificationsSave,
              saving: S.notificationsSaving,
              savedChanges: t.ui.savedChanges,
              mute: S.notificationsMute,
            }}
          />
        </section>

        <section id="seguridad" className="card settings-section" aria-labelledby="seguridad-title">
          <div className="settings-section-head">
            <h2 id="seguridad-title">{S.securityTitle}</h2>
          </div>
          <ChangePasswordForm
            labels={{
              currentPassword: S.securityCurrentPassword,
              newPassword: S.securityNewPassword,
              confirmPassword: S.securityConfirmPassword,
              showPassword: S.securityShowPassword,
              hidePassword: S.securityHidePassword,
              passwordRule: S.securityPasswordRule,
              passwordTooLong: S.securityPasswordTooLong,
              passwordsMatch: S.securityPasswordsMatch,
              passwordsDiffer: S.securityPasswordsDiffer,
              save: S.securitySavePassword,
              saving: S.securitySavingPassword,
              savedChanges: t.ui.savedChanges,
              otherSessions: S.securityOtherSessions,
            }}
          />
          <SignOutForm
            action={signOutAction}
            userId={actor.id}
            pendingConfirm={t.sidebar.signOutPendingConfirm}
            className="settings-pref-row mt-5 pt-4"
          >
            <span className="text-sm text-[var(--steel)]">{S.securitySignOutHint}</span>
            <button type="submit" className="btn btn-ghost btn-sm">
              <LogOut size={13} />
              <span>{t.sidebar.signOut}</span>
            </button>
          </SignOutForm>
        </section>

        {isAdmin && (
          <section id="empresa" className="card settings-section" aria-labelledby="empresa-title">
            <div className="settings-section-head">
              <h2 id="empresa-title">{S.companyTitle}</h2>
              <p>{S.companyHint}</p>
            </div>
            <CompanySealCard
              sealKey={user.company.sealKey}
              labels={{
                sealTitle: A.sealTitle,
                sealHint: A.sealHint,
                noSeal: A.noSeal,
                sealUpload: A.sealUpload,
                chooseFile: A.chooseFile,
                fileRequired: t.serverErrors.fileRequired,
              }}
            />
          </section>
        )}
      </div>
    </div>
  );
}
