"use client";
import { useActionState, useId, useRef, useState, type ReactNode } from "react";
import { SubmitButton } from "@/components/submit-button";
import type { FormError } from "@/lib/errors/form-result";

type ConfirmAction = (
  prev: FormError | null,
  formData: FormData,
) => Promise<FormError | null | void> | FormError | null | void;

export type ConfirmDialogState = { error: string; session: number } | null;

/** Only show an error returned for the dialog's current open session. */
export function visibleDialogError(state: ConfirmDialogState, session: number): string | null {
  return state && state.session === session ? state.error : null;
}

/**
 * Run a confirmation action bound to the current dialog open session.
 * Closes directly on success (even for synchronous/fast local actions where
 * `pending` never commits a render) and ignores completions from an older
 * session if the user cancelled and reopened.
 */
export async function runConfirmAction(
  action: ConfirmAction,
  prev: ConfirmDialogState,
  formData: FormData,
  getSession: () => number,
  onSuccessClose: () => void,
): Promise<ConfirmDialogState> {
  const activeSession = getSession();
  const prevError = visibleDialogError(prev, activeSession);
  const result = await action(prevError ? { error: prevError } : null, formData);
  if (result?.error) return { error: result.error, session: activeSession };
  if (getSession() === activeSession) onSuccessClose();
  return null;
}

/**
 * A button that asks before it acts. The action runs only from the dialog's
 * own submit button; Cancel and Escape do nothing. A native modal <dialog>, so
 * focus stays inside it and returns to the trigger on close. An expected
 * refusal stays in the dialog instead of replacing the page.
 */
export function ConfirmDialog({
  action, fields, trigger, triggerClassName = "btn btn-ghost", title, body, confirmLabel, cancelLabel, typedConfirmation,
}: {
  action: ConfirmAction;
  /** Hidden inputs posted with the confirmation. */
  fields: Record<string, string>;
  trigger: ReactNode;
  triggerClassName?: string;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  typedConfirmation?: { label: string; value: string };
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const sessionRef = useRef(0);
  const [session, setSession] = useState(0);
  const [typed, setTyped] = useState("");
  const [state, formAction] = useActionState(
    (prev: ConfirmDialogState, formData: FormData) =>
      runConfirmAction(action, prev, formData, () => sessionRef.current, () => dialog.current?.close()),
    null,
  );
  const canConfirm = !typedConfirmation || typed.trim().toLowerCase() === typedConfirmation.value.toLowerCase();
  const error = visibleDialogError(state, session);
  const titleId = useId();
  const bodyId = useId();

  const advanceSession = () => {
    sessionRef.current += 1;
    setSession(sessionRef.current);
    setTyped("");
  };

  return (
    <>
      <button
        type="button"
        className={triggerClassName}
        aria-haspopup="dialog"
        onClick={() => {
          advanceSession();
          dialog.current?.showModal();
        }}
      >
        {trigger}
      </button>
      <dialog
        ref={dialog}
        className="confirm-dialog"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        onClose={advanceSession}
      >
        <h2 id={titleId}>{title}</h2>
        <p id={bodyId}>{body}</p>
        <form action={formAction} onSubmit={(event) => { if (!canConfirm) event.preventDefault(); }}>
          {Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
          {typedConfirmation && (
            <label className="confirm-typed form-label">
              {typedConfirmation.label}
              <input className="input" value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" />
            </label>
          )}
          {error && <p role="alert" className="form-error">{error}</p>}
          <button type="button" className="btn btn-ghost" autoFocus onClick={() => dialog.current?.close()}>{cancelLabel}</button>
          <SubmitButton className="btn btn-accent" disabled={!canConfirm}>{confirmLabel}</SubmitButton>
        </form>
      </dialog>
    </>
  );
}
