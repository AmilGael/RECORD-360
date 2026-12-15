"use client";

import {
  createContext,
  startTransition,
  useContext,
  type ComponentPropsWithoutRef,
  type FormEvent,
  type Ref,
} from "react";

const FormPendingContext = createContext(false);

/** True while an enclosing `<ActionForm>` transition is running. */
export function useFormPending(): boolean {
  return useContext(FormPendingContext);
}

/**
 * Dispatch a `useActionState` action without React 19's `<form action={...}>`
 * automatic `form.reset()`. Includes the clicked submitter so named submit
 * buttons (e.g. INTEGRATE / REJECT) still post their value.
 *
 * Callers reset the form explicitly on success (e.g. `formRef.current?.reset()`).
 */
export function submitPreservedForm(
  event: FormEvent<HTMLFormElement>,
  dispatch: (formData: FormData) => void,
  transform?: (formData: FormData) => FormData | false | void,
) {
  event.preventDefault();
  const form = event.currentTarget;
  const native = event.nativeEvent as SubmitEvent | undefined;
  const submitter = native && "submitter" in native ? native.submitter : null;
  const fd = submitter instanceof HTMLElement ? new FormData(form, submitter) : new FormData(form);
  if (transform) {
    const next = transform(fd);
    if (next === false) return;
    startTransition(() => dispatch(next ?? fd));
    return;
  }
  startTransition(() => dispatch(fd));
}

/**
 * A `<form>` wired to `useActionState` that preserves user input (including
 * picked files and custom date fields) when the action returns an error.
 * Provides `FormPendingContext` so nested `<SubmitButton>` and `<FileField>`
 * still reflect pending state even when children are server-rendered.
 */
export function ActionForm({
  onAction,
  pending,
  transform,
  onSubmit,
  ref,
  children,
  ...rest
}: Omit<ComponentPropsWithoutRef<"form">, "action"> & {
  ref?: Ref<HTMLFormElement>;
  onAction: (formData: FormData) => void;
  pending: boolean;
  /** Optional pre-submit hook to validate or mutate FormData. Return `false` to abort. */
  transform?: (formData: FormData) => FormData | false | void;
}) {
  return (
    <FormPendingContext.Provider value={pending}>
      <form
        ref={ref}
        {...rest}
        onSubmit={(event) => {
          if (pending) {
            event.preventDefault();
            return;
          }
          onSubmit?.(event);
          if (event.defaultPrevented) return;
          submitPreservedForm(event, onAction, transform);
        }}
      >
        {children}
      </form>
    </FormPendingContext.Provider>
  );
}
