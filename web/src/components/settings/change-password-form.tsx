"use client";

import { useActionState } from "react";
import { changeOwnPasswordForm } from "@/app/actions/account";
import { PasswordField, PasswordFields } from "@/components/password-fields";
import { SubmitButton } from "@/components/submit-button";
import type { FormError } from "@/lib/errors/form-result";

export function ChangePasswordForm({ labels }: {
  labels: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
    showPassword: string;
    hidePassword: string;
    passwordRule: string;
    passwordsMatch: string;
    passwordsDiffer: string;
    save: string;
    saving: string;
    otherSessions: string;
  };
}) {
  const [state, formAction] = useActionState<FormError | null, FormData>(changeOwnPasswordForm, null);

  return (
    <form action={formAction} className="form-stack">
      <div className="form-group">
        <label className="form-label" htmlFor="current-password">{labels.currentPassword}</label>
        <PasswordField
          id="current-password"
          name="currentPassword"
          autoComplete="current-password"
          showLabel={labels.showPassword}
          hideLabel={labels.hidePassword}
        />
      </div>
      <PasswordFields
        password={labels.newPassword}
        confirm={labels.confirmPassword}
        showLabel={labels.showPassword}
        hideLabel={labels.hidePassword}
        ruleLabel={labels.passwordRule}
        matchLabel={labels.passwordsMatch}
        differLabel={labels.passwordsDiffer}
      />
      {state?.error && <p className="form-error" role="alert">{state.error}</p>}
      <SubmitButton className="btn btn-accent" pendingLabel={labels.saving}>{labels.save}</SubmitButton>
      <p className="form-hint">{labels.otherSessions}</p>
    </form>
  );
}
