"use client";
import { useActionState, useId } from "react";
import Link from "next/link";
import { requestPasswordReset, type ForgotPasswordState } from "@/app/actions/password-reset";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { AlertCircle, CheckCircle } from "@/components/icons";
import type { Dict } from "@/i18n/dictionaries";

const initial: ForgotPasswordState = { status: "idle" };

export function ForgotPasswordForm({
  copy,
  backToLogin,
  goToHome,
}: {
  copy: Dict["forgotPassword"];
  backToLogin: string;
  goToHome: string;
}) {
  const [state, action, pending] = useActionState(requestPasswordReset, initial);
  const emailId = useId();

  if (state.status === "sent") {
    return (
      <>
        <div className="auth-card-body">
          <div className="auth-success-box" role="status">
            <div className="auth-success-icon" aria-hidden="true">
              <CheckCircle size={22} />
            </div>
            <div className="auth-kicker">
              <span className="auth-kicker-dot" aria-hidden="true" />
              <span>Raphel</span>
            </div>
            <h1 className="auth-title">{copy.title}</h1>
            <p className="auth-lead">{copy.sent}</p>
            <Link href="/login" className="btn btn-ink btn-full">
              {backToLogin}
            </Link>
          </div>
        </div>
        <div className="auth-card-foot">
          <Link href="/">{goToHome}</Link>
        </div>
      </>
    );
  }

  return (
    <ActionForm onAction={action} pending={pending}>
      <div className="auth-card-body">
        <div className="auth-kicker">
          <span className="auth-kicker-dot" aria-hidden="true" />
          <span>Raphel</span>
        </div>
        <h1 className="auth-title">{copy.title}</h1>

        {state.status === "error" && (
          <div role="alert" className="auth-alert is-error mt-4">
            <AlertCircle size={16} />
            <span>{state.message}</span>
          </div>
        )}

        <div className="auth-form mt-4">
          <div className="form-group">
            <label className="form-label" htmlFor={emailId}>{copy.email}</label>
            <input
              id={emailId}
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

          {/* Honeypot: hidden from users, bots fill it. */}
          <input
            name="company_site"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            className="auth-honeypot"
          />

          <SubmitButton
            className="btn btn-ink btn-full"
            pendingLabel={copy.pending}
            disabled={pending}
          >
            {copy.submit}
          </SubmitButton>
        </div>
      </div>

      <div className="auth-card-foot">
        <Link href="/login">{backToLogin}</Link>
      </div>
    </ActionForm>
  );
}
