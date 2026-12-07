"use client";
import { useActionState, useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { SubmitButton } from "@/components/submit-button";
import type { FormError } from "@/lib/errors/form-result";

type ConfirmAction = (
  prev: FormError | null,
  formData: FormData,
) => Promise<FormError | null | void> | FormError | null | void;

export type ConfirmDialogState = { error: string; session: number } | null;

const CLOSE_MS = 160;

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
 * own submit button; Cancel, clicking the backdrop, and Escape close the dialog
 * without acting. A native modal <dialog>, so focus stays inside it and returns
 * to the trigger on close. An expected refusal stays in the dialog instead of
 * replacing the page.
 */
export function ConfirmDialog({
  action,
  fields,
  trigger,
  triggerClassName = "btn btn-ghost",
  title,
  body,
  confirmLabel,
  cancelLabel,
  typedConfirmation,
  variant = "accent",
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
  variant?: "danger" | "accent";
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeTimer = useRef<number | null>(null);
  const sessionRef = useRef(0);
  const [session, setSession] = useState(0);
  const [typed, setTyped] = useState("");
  const [closing, setClosing] = useState(false);

  const clearCloseTimer = useCallback(() => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);

  useEffect(() => clearCloseTimer, [clearCloseTimer]);

  const closeAnimated = useCallback(() => {
    const el = dialog.current;
    if (!el || !el.open || closeTimer.current !== null) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (reduced) {
      el.close();
      return;
    }
    setClosing(true);
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      setClosing(false);
      if (el.open) el.close();
    }, CLOSE_MS);
  }, []);

  const [state, formAction] = useActionState(
    (prev: ConfirmDialogState, formData: FormData) =>
      runConfirmAction(action, prev, formData, () => sessionRef.current, closeAnimated),
    null,
  );
  const canConfirm =
    !typedConfirmation || typed.trim().toLowerCase() === typedConfirmation.value.toLowerCase();
  const error = visibleDialogError(state, session);
  const titleId = useId();
  const bodyId = useId();

  const advanceSession = () => {
    clearCloseTimer();
    setClosing(false);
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
        className={`confirm-dialog${closing ? " is-closing" : ""}`}
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        onCancel={(event) => {
          event.preventDefault();
          closeAnimated();
        }}
        onClick={(event) => {
          const el = dialog.current;
          if (!el || event.target !== el) return;
          const rect = el.getBoundingClientRect();
          const inside =
            event.clientX >= rect.left &&
            event.clientX <= rect.right &&
            event.clientY >= rect.top &&
            event.clientY <= rect.bottom;
          if (!inside) closeAnimated();
        }}
        onClose={advanceSession}
      >
        <h2 id={titleId}>{title}</h2>
        <p id={bodyId}>{body}</p>
        <form
          action={formAction}
          onSubmit={(event) => {
            if (!canConfirm) event.preventDefault();
          }}
        >
          {Object.entries(fields).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          {typedConfirmation && (
            <label className="confirm-typed form-label">
              {typedConfirmation.label}
              <input
                className="input"
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                autoComplete="off"
              />
            </label>
          )}
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <button
            type="button"
            className="btn btn-ghost"
            autoFocus
            onClick={closeAnimated}
          >
            {cancelLabel}
          </button>
          <SubmitButton
            className={variant === "danger" ? "btn btn-danger-soft" : "btn btn-accent"}
            disabled={!canConfirm}
          >
            {confirmLabel}
          </SubmitButton>
        </form>
      </dialog>
    </>
  );
}
