"use client";
import { useEffect, useId, useRef, useState, type ChangeEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { useFormPending } from "@/components/action-form";
import { Upload } from "@/components/icons";

/**
 * A file picker behind the app's own button. The native input draws "Choose
 * File / No file chosen" in the browser's language, so it stays off screen; the
 * chosen names are written beside the button. `submitOnChange` sends the form
 * as soon as a file is picked.
 */
export function FileField({
  label,
  icon = <Upload size={12} />,
  submitOnChange = false,
  className = "btn btn-ghost",
  onChange,
  onInvalid,
  disabled,
  requiredMessage,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  ...input
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label: string; icon?: ReactNode; submitOnChange?: boolean; requiredMessage?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const errorId = useId();
  const labelTextId = useId();
  const [missing, setMissing] = useState(false);
  const [names, setNames] = useState("");
  const { pending: statusPending } = useFormStatus();
  const contextPending = useFormPending();
  const pending = statusPending || contextPending;

  // form.reset() (after a save) empties the input without a change event.
  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const clear = () => { setNames(""); setMissing(false); };
    form.addEventListener("reset", clear);
    return () => form.removeEventListener("reset", clear);
  }, []);

  function picked(event: ChangeEvent<HTMLInputElement>) {
    onChange?.(event);
    // Read after the caller: a rejected selection is cleared by then.
    const files = [...(event.target.files ?? [])];
    setNames(event.target.value ? files.map((f) => f.name).join(", ") : "");
    if (files.length) setMissing(false);
    if (submitOnChange && files.length > 0) event.target.form?.requestSubmit();
  }

  const describedBy = [ariaDescribedBy, missing ? errorId : undefined].filter(Boolean).join(" ") || undefined;
  const computedLabelledBy = ariaLabelledBy ? `${ariaLabelledBy} ${labelTextId}` : undefined;

  return (
    <span className="file-field">
      <button
        ref={trigger}
        type="button"
        aria-labelledby={computedLabelledBy}
        aria-describedby={describedBy}
        aria-invalid={missing || ariaInvalid ? true : undefined}
        className={className}
        disabled={disabled || pending}
        aria-busy={submitOnChange && pending}
        onClick={() => ref.current?.click()}
      >
        {icon}
        <span id={labelTextId}>{label}</span>
      </button>
      <input ref={ref} type="file" hidden tabIndex={-1} disabled={disabled} onChange={picked} {...input}
        onInvalid={(event) => {
          onInvalid?.(event);
          if (requiredMessage && event.currentTarget.validity.valueMissing) {
            event.preventDefault();
            setMissing(true);
            trigger.current?.focus();
          }
        }}
      />
      {missing && <span id={errorId} role="alert" className="form-error">{requiredMessage}</span>}
      {names && <span className="file-field-names mono">{names}</span>}
    </span>
  );
}
