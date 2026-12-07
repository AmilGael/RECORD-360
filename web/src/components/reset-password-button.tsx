"use client";
import { useState } from "react";
import { resetUserPasswordForm } from "@/app/actions/admin";
import { InlineActionForm } from "@/components/inline-action-form";
import { SubmitButton } from "@/components/submit-button";

type T = { resetPw: string; resetConfirm: string; yes: string; no: string };

export function ResetPasswordButton({ userId, t }: { userId: string; t: T }) {
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="mono"
        style={{
          background: "none",
          border: "none",
          cursor: "pointer",
          color: "var(--steel)",
          fontSize: "0.75rem",
          letterSpacing: "0.08em",
          transition: "color 0.18s var(--ease)",
        }}
      >
        {t.resetPw}
      </button>
    );
  }

  return (
    <InlineActionForm action={resetUserPasswordForm} className="inline-confirm">
      <input type="hidden" name="userId" value={userId} />
      <span className="mono" style={{ fontSize: "0.75rem", color: "var(--accent-text, var(--accent-deep))" }}>{t.resetConfirm}</span>
      <SubmitButton className="btn btn-accent" style={{ padding: "0.25rem 0.65rem", fontSize: "0.75rem" }}>{t.yes}</SubmitButton>
      <button
        type="button"
        onClick={() => setConfirming(false)}
        className="btn btn-ghost"
        style={{ padding: "0.25rem 0.65rem", fontSize: "0.75rem" }}
      >
        {t.no}
      </button>
    </InlineActionForm>
  );
}
