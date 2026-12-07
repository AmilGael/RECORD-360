"use client";
import { useActionState } from "react";
import Link from "next/link";
import { resetPassword, type ResetPasswordState } from "@/app/actions/password-reset";
import { PasswordFields } from "@/components/password-fields";
import { SubmitButton } from "@/components/submit-button";
import { AlertCircle } from "@/components/icons";
import type { Dict } from "@/i18n/dictionaries";

const initial: ResetPasswordState = { status: "idle" };

export function ResetPasswordForm({
  token,
  copy,
  ui,
}: {
  token: string;
  copy: Dict["resetPassword"];
  ui: Pick<
    Dict["ui"],
    | "showPassword"
    | "hidePassword"
    | "passwordRule"
    | "passwordsMatch"
    | "passwordsDiffer"
    | "backToLogin"
    | "requestNewLink"
  >;
}) {
  const [state, action, pending] = useActionState(resetPassword, initial);

  return (
    <form action={action}>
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

        <input type="hidden" name="token" value={token} />

        <div className="auth-form mt-4">
          <PasswordFields
            password={copy.password}
            confirm={copy.confirm}
            showLabel={ui.showPassword}
            hideLabel={ui.hidePassword}
            ruleLabel={ui.passwordRule}
            matchLabel={ui.passwordsMatch}
            differLabel={ui.passwordsDiffer}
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
        <Link href="/forgot-password">{ui.requestNewLink}</Link>
        <Link href="/login">{ui.backToLogin}</Link>
      </div>
    </form>
  );
}
