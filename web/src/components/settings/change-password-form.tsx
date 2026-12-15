"use client";

import { useActionState, useEffect, useId, useRef } from "react";
import { changeOwnPasswordForm } from "@/app/actions/account";
import { ActionForm } from "@/components/action-form";
import { PasswordField, PasswordFields } from "@/components/password-fields";
import { SubmitButton } from "@/components/submit-button";
import { useToast } from "@/components/ui/toast";

type Result =
  | { ok: true; seq: number; resetSeq: number }
  | { ok: false; error: string; seq: number; resetSeq: number };

async function submitPassword(prev: Result | null, formData: FormData): Promise<Result> {
  const result = await changeOwnPasswordForm(null, formData);
  const seq = (prev?.seq ?? 0) + 1;
  if (result?.error) return { ok: false, error: result.error, seq, resetSeq: prev?.resetSeq ?? 0 };
  return { ok: true, seq, resetSeq: seq };
}

export function ChangePasswordForm({ labels }: {
  labels: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
    showPassword: string;
    hidePassword: string;
    passwordRule: string;
    passwordTooLong: string;
    passwordsMatch: string;
    passwordsDiffer: string;
    save: string;
    saving: string;
    savedChanges: string;
    otherSessions: string;
  };
}) {
  const [state, formAction, pending] = useActionState<Result | null, FormData>(submitPassword, null);
  const handledSeq = useRef(0);
  const errorId = useId();
  const { toast } = useToast();
  const hasError = Boolean(state && !state.ok);

  useEffect(() => {
    if (!state?.ok || state.seq === handledSeq.current) return;
    handledSeq.current = state.seq;
    toast({ message: labels.savedChanges, variant: "success" });
  }, [state, labels.savedChanges, toast]);

  return (
    <ActionForm key={state?.resetSeq ?? 0} onAction={formAction} pending={pending} className="form-stack">
      <div className="form-group">
        <label className="form-label" htmlFor="current-password">{labels.currentPassword}</label>
        <PasswordField
          id="current-password"
          name="currentPassword"
          autoComplete="current-password"
          showLabel={labels.showPassword}
          hideLabel={labels.hidePassword}
          aria-describedby={hasError ? errorId : undefined}
          aria-invalid={hasError || undefined}
        />
      </div>
      <PasswordFields
        password={labels.newPassword}
        confirm={labels.confirmPassword}
        showLabel={labels.showPassword}
        hideLabel={labels.hidePassword}
        ruleLabel={labels.passwordRule}
        tooLongLabel={labels.passwordTooLong}
        matchLabel={labels.passwordsMatch}
        differLabel={labels.passwordsDiffer}
        errorId={hasError ? errorId : undefined}
        invalid={hasError}
      />
      {hasError && state && !state.ok && <p id={errorId} className="form-error m-0" role="alert">{state.error}</p>}
      <SubmitButton className="btn btn-accent" pendingLabel={labels.saving}>{labels.save}</SubmitButton>
      <p className="form-hint">{labels.otherSessions}</p>
    </ActionForm>
  );
}
