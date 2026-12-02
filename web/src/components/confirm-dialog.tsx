"use client";
import { useId, useRef, useState, type ReactNode } from "react";
import { SubmitButton } from "@/components/submit-button";

/**
 * A button that asks before it acts. The action runs only from the dialog's
 * own submit button; Cancel and Escape do nothing. A native modal <dialog>, so
 * focus stays inside it and returns to the trigger on close.
 */
export function ConfirmDialog({
  action, fields, trigger, triggerClassName = "btn btn-ghost", title, body, confirmLabel, cancelLabel, typedConfirmation,
}: {
  action: (formData: FormData) => void | Promise<void>;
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
  const [typed, setTyped] = useState("");
  const canConfirm = !typedConfirmation || typed.trim().toLowerCase() === typedConfirmation.value.toLowerCase();
  const titleId = useId();
  const bodyId = useId();
  return (
    <>
      <button type="button" className={triggerClassName} aria-haspopup="dialog" onClick={() => { setTyped(""); dialog.current?.showModal(); }}>
        {trigger}
      </button>
      <dialog ref={dialog} className="confirm-dialog" aria-labelledby={titleId} aria-describedby={bodyId}>
        <h2 id={titleId}>{title}</h2>
        <p id={bodyId}>{body}</p>
        <form action={action} onSubmit={(event) => { if (!canConfirm) event.preventDefault(); }}>
          {Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
          {typedConfirmation && (
            <label className="confirm-typed form-label">
              {typedConfirmation.label}
              <input className="input" value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" />
            </label>
          )}
          <button type="button" className="btn btn-ghost" autoFocus onClick={() => dialog.current?.close()}>{cancelLabel}</button>
          <SubmitButton className="btn btn-accent" disabled={!canConfirm}>{confirmLabel}</SubmitButton>
        </form>
      </dialog>
    </>
  );
}
