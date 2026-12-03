"use client";
import { useActionState, useId } from "react";
import Link from "next/link";
import { requestAccess, type RequestAccessState } from "@/app/actions/access";
import type { Dict } from "@/i18n/dictionaries";

const initial: RequestAccessState = { status: "idle" };

export function RequestAccessForm({ copy }: { copy: Dict["requestAccess"] }) {
  const [state, action, pending] = useActionState(requestAccess, initial);
  const businessId = useId();
  const nameId = useId();
  const emailId = useId();
  const phoneId = useId();
  const websiteId = useId();
  const messageId = useId();

  return (
    <main className="grid-bg" style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
      <form action={action} className="card" style={{ width: "100%", maxWidth: 420, padding: "26px 22px" }}>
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
        <div className="form-group" style={{ marginBottom: 10 }}>
          <label className="form-label" htmlFor={businessId}>{copy.business}</label>
          <input id={businessId} name="business" placeholder={copy.business} required className="input" />
        </div>
        <div className="form-group" style={{ marginBottom: 10 }}>
          <label className="form-label" htmlFor={nameId}>{copy.name}</label>
          <input id={nameId} name="name" placeholder={copy.name} required className="input" />
        </div>
        <div className="form-group" style={{ marginBottom: 10 }}>
          <label className="form-label" htmlFor={emailId}>{copy.email}</label>
          <input id={emailId} name="email" type="email" placeholder={copy.email} required className="input" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="email" />
        </div>
        <div className="form-group" style={{ marginBottom: 10 }}>
          <label className="form-label" htmlFor={phoneId}>{copy.phone}</label>
          <input id={phoneId} name="phone" placeholder={copy.phoneHint} required className="input" inputMode="tel" autoComplete="tel" />
        </div>
        <div className="form-group" style={{ marginBottom: 10 }}>
          <label className="form-label" htmlFor={websiteId}>{copy.website}</label>
          <input id={websiteId} name="website" className="input" />
        </div>
        <div className="form-group" style={{ marginBottom: 18 }}>
          <label className="form-label" htmlFor={messageId}>{copy.message}</label>
          <textarea id={messageId} name="message" className="input" style={{ minHeight: 72 }} />
        </div>
        {/* Honeypot: hidden from users, bots fill it. */}
        <input name="company_site" tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: "-9999px", width: 1, height: 1 }} />
        <button type="submit" className="btn btn-accent" style={{ width: "100%" }} disabled={pending}>
          {pending ? copy.pending : copy.submit}
        </button>
        <div style={{ marginTop: 14 }}>
          <Link href="/login" className="mono text-steel" style={{ fontSize: "0.66rem", textDecoration: "none" }}>{copy.haveAccount}</Link>
        </div>
      </form>
    </main>
  );
}
