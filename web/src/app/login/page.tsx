import { signIn } from "@/auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { getDict } from "@/i18n/server";
import { AuthShell } from "@/components/auth-shell";
import { PasswordField } from "@/components/password-fields";
import { SubmitButton } from "@/components/submit-button";
import { AlertCircle, CheckCircle } from "@/components/icons";
import { classifySignInError } from "@/lib/auth/errors";
import { safeCallbackUrl } from "./safe-callback-url";


export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; activated?: string; reset?: string; callbackUrl?: string | string[] }>;
}) {
  const { error, activated, reset, callbackUrl } = await searchParams;
  const { lang, t } = await getDict();
  const T = t.login;
  const nextUrl = safeCallbackUrl(callbackUrl);

  async function doLogin(formData: FormData) {
    "use server";
    const target = safeCallbackUrl(String(formData.get("callbackUrl") ?? ""));
    try {
      await signIn("credentials", {
        email: formData.get("email"),
        password: formData.get("password"),
        redirect: false,
      });
    } catch (e) {
      const code = classifySignInError(e);
      if (code === "service") console.error("[login] sign-in service error", e);
      const suffix = target !== "/app" ? `&callbackUrl=${encodeURIComponent(target)}` : "";
      redirect(`/login?error=${code}${suffix}`);
    }
    redirect(target);
  }

  return (
    <AuthShell lang={lang} blackBox={t.common.blackBox}>
      <form action={doLogin}>
        {nextUrl !== "/app" && <input type="hidden" name="callbackUrl" value={nextUrl} />}
        <div className="auth-card-body">
          <div className="auth-kicker">
            <span className="auth-kicker-dot" aria-hidden="true" />
            <span>{T.kicker}</span>
          </div>
          <h1 className="auth-title">{T.title}</h1>

          {error && (
            <div role="alert" className="auth-alert is-error mt-4">
              <AlertCircle size={16} />
              <span>
                {error === "locked" ? (
                  <>
                    {T.locked}{" "}
                    <Link href="/forgot-password" className="auth-link">
                      {T.forgot}
                    </Link>
                  </>
                ) : error === "service" ? (
                  T.serviceError
                ) : (
                  T.error
                )}
              </span>
            </div>
          )}

          {activated && (
            <div role="status" className="auth-alert is-success mt-4">
              <CheckCircle size={16} />
              <span>{T.activated}</span>
            </div>
          )}

          {reset && (
            <div role="status" className="auth-alert is-success mt-4">
              <CheckCircle size={16} />
              <span>{T.resetDone}</span>
            </div>
          )}

          <div className="auth-form mt-4">
            <div className="form-group">
              <label className="form-label" htmlFor="login-email">{T.email}</label>
              <input
                id="login-email"
                name="email"
                type="email"
                required
                className="input"
                autoComplete="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                inputMode="email"
                autoFocus
              />
            </div>

            <div className="form-group">
              <div className="auth-inline-row">
                <label className="form-label" htmlFor="login-password">{T.password}</label>
                <Link href="/forgot-password" className="auth-link">{T.forgot}</Link>
              </div>
              <PasswordField
                id="login-password"
                name="password"
                autoComplete="current-password"
                showLabel={t.ui.showPassword}
                hideLabel={t.ui.hidePassword}
              />
            </div>

            <SubmitButton className="btn btn-ink btn-full" pendingLabel={t.common.loading}>
              {T.submit}
            </SubmitButton>
          </div>
        </div>

        <div className="login-foot">
          <Link href="/request-access">{T.noAccount}</Link>
          <Link href="/">{T.back}</Link>
        </div>
      </form>
    </AuthShell>
  );
}
