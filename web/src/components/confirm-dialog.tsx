"use client";
import { useActionState, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { SubmitButton } from "@/components/submit-button";
import type { FormError } from "@/lib/errors/form-result";

type ConfirmAction = (
  prev: FormError | null,
  formData: FormData,
) => Promise<FormError | null | void> | FormError | null | void;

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
  const submitted = useRef(false);
  const [typed, setTyped] = useState("");
  const [state, formAction, pending] = useActionState(async (prev: FormError | null, formData: FormData) => {
    const result = await action(prev, formData);
    return result ?? null;
  }, null);
  const canConfirm = !typedConfirmation || typed.trim().toLowerCase() === typedConfirmation.value.toLowerCase();
  const titleId = useId();
  const bodyId = useId();

  useEffect(() => {
    if (pending) submitted.current = true;
  }, [pending]);
  useEffect(() => {
    if (!pending && submitted.current) {
      submitted.current = false;
      if (!state?.error) dialog.current?.close();
    }
  }, [pending, state]);

  return (
    <>
      <button type="button" className={triggerClassName} aria-haspopup="dialog" onClick={() => { setTyped(""); dialog.current?.showModal(); }}>
        {trigger}
      </button>
      <dialog ref={dialog} className="confirm-dialog" aria-labelledby={titleId} aria-describedby={bodyId}>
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
          {state?.error && <p role="alert" className="form-error">{state.error}</p>}
          <button type="button" className="btn btn-ghost" autoFocus onClick={() => dialog.current?.close()}>{cancelLabel}</button>
          <SubmitButton className="btn btn-accent" disabled={!canConfirm}>{confirmLabel}</SubmitButton>
        </form>
      </dialog>
    </>
  );
}
