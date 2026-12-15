"use client";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { signPartidaAction, type SignResult } from "@/app/actions/signatures";
import { ActionForm } from "@/components/action-form";
import { Eye, EyeOff } from "@/components/icons";

export function SignPartidaForm({
  partidaId,
  t,
}: {
  partidaId: string;
  t: {
    sign: string;
    password: string;
    statement: string;
    statementPlaceholder: string;
    signed: string;
    showPassword?: string;
    hidePassword?: string;
  };
}) {
  const [state, action, pending] = useActionState<SignResult | null, FormData>(signPartidaAction, null);
  const [showPassword, setShowPassword] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const statementId = useId();
  // A stable id: one signing form per partida page, and e2e/pending-signatures targets it.
  const passwordId = "sign-password";

  // Pendientes links to #firma. The route's loading screen swallows the
  // browser's own jump, so make it once the section exists (as #composer does).
  useEffect(() => {
    if (window.location.hash === "#firma") document.getElementById("firma")?.scrollIntoView({ block: "start" });
  }, []);

  // Clear the password on success; keep input intact on error.
  useEffect(() => {
    if (state?.ok) {
      formRef.current?.reset();
      setShowPassword(false);
    }
  }, [state]);

  return (
    <ActionForm ref={formRef} onAction={action} pending={pending} className="partida-signature-form">
      <input type="hidden" name="partidaId" value={partidaId} />
      <div className="form-group m-0">
        <label className="form-label" htmlFor={statementId}>{t.statement}</label>
        <input id={statementId} name="statement" className="input w-full" placeholder={t.statementPlaceholder} />
      </div>
      <div className="form-group m-0">
        <label className="form-label" htmlFor={passwordId}>{t.password}</label>
        <div className="relative">
          <input
            id={passwordId}
            name="password"
            type={showPassword ? "text" : "password"}
            className="input w-full pr-10"
            required
            autoComplete="current-password"
          />
          <button
            type="button"
            className="search-clear"
            aria-label={showPassword ? (t.hidePassword ?? "Ocultar") : (t.showPassword ?? "Mostrar")}
            aria-pressed={showPassword}
            onClick={() => setShowPassword((prev) => !prev)}
          >
            {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
      </div>
      <button type="submit" disabled={pending} aria-busy={pending} className="btn btn-ghost">{t.sign}</button>
      {state && !state.ok && (
        <p role="alert" className="form-error m-0">{state.error}</p>
      )}
      {state?.ok && <p role="status" className="form-ok m-0">{t.signed}</p>}
    </ActionForm>
  );
}
