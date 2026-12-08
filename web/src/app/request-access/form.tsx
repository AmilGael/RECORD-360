"use client";
import { useActionState, useId } from "react";
import Link from "next/link";
import { requestAccess, type RequestAccessState } from "@/app/actions/access";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { AlertCircle, CheckCircle } from "@/components/icons";
import type { Dict } from "@/i18n/dictionaries";

const initial: RequestAccessState = { status: "idle" };

function OptionalFieldLabel({ label, optionalLabel }: { label: string; optionalLabel: string }) {
  const base = label.includes(optionalLabel) ? label.replace(optionalLabel, "").trim() : label;
  return (
    <>
      {base}{" "}
      <span className="font-normal text-[var(--steel)]">{optionalLabel}</span>
    </>
  );
}

export function RequestAccessForm({
  copy,
  optionalLabel,
  backToLogin,
  goToHome,
}: {
  copy: Dict["requestAccess"];
  optionalLabel: string;
  backToLogin: string;
  goToHome: string;
}) {
  const [state, action, pending] = useActionState(requestAccess, initial);
  const businessId = useId();
  const nameId = useId();
  const emailId = useId();
  const phoneId = useId();
  const websiteId = useId();
  const messageId = useId();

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
            <Link href="/" className="btn btn-ghost btn-full">
              {goToHome}
            </Link>
          </div>
        </div>
        <div className="auth-card-foot">
          <Link href="/login">{backToLogin}</Link>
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
            <label className="form-label" htmlFor={businessId}>{copy.business}</label>
            <input
              id={businessId}
              name="business"
              required
              className="input"
              autoComplete="organization"
              autoFocus
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor={nameId}>{copy.name}</label>
            <input
              id={nameId}
              name="name"
              required
              className="input"
              autoComplete="name"
            />
          </div>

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
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor={phoneId}>{copy.phone}</label>
            <input
              id={phoneId}
              name="phone"
              type="tel"
              placeholder={copy.phoneHint}
              required
              className="input"
              inputMode="tel"
              autoComplete="tel"
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor={websiteId}>
              <OptionalFieldLabel label={copy.website} optionalLabel={optionalLabel} />
            </label>
            <input
              id={websiteId}
              name="website"
              type="url"
              placeholder="https://"
              className="input"
              inputMode="url"
              autoComplete="url"
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor={messageId}>
              <OptionalFieldLabel label={copy.message} optionalLabel={optionalLabel} />
            </label>
            <textarea id={messageId} name="message" className="input" rows={3} />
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
            className="btn btn-accent btn-full"
            pendingLabel={copy.pending}
            disabled={pending}
          >
            {copy.submit}
          </SubmitButton>
        </div>
      </div>

      <div className="auth-card-foot">
        <Link href="/login">{copy.haveAccount}</Link>
      </div>
    </ActionForm>
  );
}
