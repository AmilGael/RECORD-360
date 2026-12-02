"use client";
import { useEffect, useRef, useState, type ChangeEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Upload } from "@/components/icons";

/**
 * A file picker behind the app's own button. The native input draws "Choose
 * File / No file chosen" in the browser's language, so it stays off screen; the
 * chosen names are written beside the button. `submitOnChange` sends the form
 * as soon as a file is picked.
 */
export function FileField({
  label, icon = <Upload size={12} />, submitOnChange = false, className = "btn btn-ghost", onChange, disabled, ...input
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label: string; icon?: ReactNode; submitOnChange?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [names, setNames] = useState("");
  const { pending } = useFormStatus();

  // form.reset() (after a save) empties the input without a change event.
  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const clear = () => setNames("");
    form.addEventListener("reset", clear);
    return () => form.removeEventListener("reset", clear);
  }, []);

  function picked(event: ChangeEvent<HTMLInputElement>) {
    onChange?.(event);
    // Read after the caller: a rejected selection is cleared by then.
    const files = [...(event.target.files ?? [])];
    setNames(event.target.value ? files.map((f) => f.name).join(", ") : "");
    if (submitOnChange && files.length > 0) event.target.form?.requestSubmit();
  }

  return (
    <span className="file-field">
      <button
        type="button"
        className={className}
        disabled={disabled || pending}
        aria-busy={submitOnChange && pending}
        onClick={() => ref.current?.click()}
      >
        {icon}
        {label}
      </button>
      <input ref={ref} type="file" hidden tabIndex={-1} disabled={disabled} onChange={picked} {...input} />
      {names && <span className="file-field-names mono">{names}</span>}
    </span>
  );
}
