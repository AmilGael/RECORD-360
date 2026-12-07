"use client";
import { useActionState } from "react";
import { verifyPartidaChain, type VerifyResult } from "@/app/actions/verify";
import { SubmitButton } from "@/components/submit-button";
import { AlertTriangle, ShieldCheck } from "@/components/icons";

type T = {
  verify: string;
  verifying?: string;
  verifyOk: string;
  verifyBroken: string;
  verifyError: string;
};

export function PartidaVerifyButton({ partidaId, t }: { partidaId: string; t: T }) {
  const [state, formAction] = useActionState<VerifyResult | null, FormData>(verifyPartidaChain, null);

  return (
    <form action={formAction} className="inline-flex items-center gap-2.5 flex-wrap">
      <input type="hidden" name="partidaId" value={partidaId} />
      <SubmitButton
        className="btn btn-ghost"
        pendingLabel={t.verifying ?? "…"}
      >
        <ShieldCheck size={15} />
        <span>{t.verify}</span>
      </SubmitButton>
      {state && state.status === "ok" && (
        <span
          role="status"
          className="mono tabular inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--state-active)]"
        >
          <ShieldCheck size={15} />
          <span>{t.verifyOk} ({state.count})</span>
        </span>
      )}
      {state && state.status === "broken" && (
        <span
          role="alert"
          className="mono inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--state-blocked)]"
        >
          <AlertTriangle size={15} />
          <span>{t.verifyBroken}</span>
        </span>
      )}
      {state && state.status === "error" && (
        <span
          role="alert"
          className="mono inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--state-blocked)]"
        >
          <AlertTriangle size={15} />
          <span>{t.verifyError}</span>
        </span>
      )}
    </form>
  );
}
