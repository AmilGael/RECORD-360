"use client";
import { useActionState, useId } from "react";
import Link from "next/link";
import { requestPasswordReset, type ForgotPasswordState } from "@/app/actions/password-reset";
import type { Dict } from "@/i18n/dictionaries";

const initial: ForgotPasswordState = { status: "idle" };

export function ForgotPasswordForm({ copy }: { copy: Dict["forgotPassword"] }) {
  const [state, action, pending] = useActionState(requestPasswordReset, initial);
  const emailId = useId();

  return (
    <main className="grid-bg" style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
      <form action={action} className="card" style={{ width: "100%", maxWidth: 380, padding: "26px 22px" }}>
        <div className="kicker">Raphel</div>
        <h1 className="h-md" style={{ margin: "6px 0 18px" }}>{copy.title}</h1>
        {state.status === "sent" && (
          <p style={{ background: "rgba(40,140,60,0.08)", border: "1px solid var(--line-strong)", padding: "9px 11px", borderRadius: 0, fontSize: "0.84rem", marginBottom: 14 }}>
            {copy.sent}
          </p>
        )}
        {state.status === "error" && (
          <p role="alert" style={{ background: "color-mix(in srgb, var(--accent) 8%, transparent)", border: "1px solid var(--accent)", color: "var(--accent-text)", padding: "9px 11px", borderRadius: 0, fontSize: "0.84rem", marginBottom: 14 }}>
            {state.message}
          </p>
        )}
        <div className="form-group" style={{ marginBottom: 18 }}>
          <label className="form-label" htmlFor={emailId}>{copy.email}</label>
          <input id={emailId} name="email" type="email" placeholder={copy.email} required className="input" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="email" autoFocus />
        </div>
        {/* Honeypot: hidden from users, bots fill it. */}
        <input name="company_site" tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: "-9999px", width: 1, height: 1 }} />
        <button type="submit" className="btn btn-ink" style={{ width: "100%" }} disabled={pending}>
          {pending ? copy.pending : copy.submit}
        </button>
        <div style={{ marginTop: 14 }}>
          <Link href="/login" className="mono text-steel" style={{ fontSize: "0.66rem", textDecoration: "none" }}>{copy.back}</Link>
        </div>
      </form>
    </main>
  );
}
