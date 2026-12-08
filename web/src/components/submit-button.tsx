"use client";
import { useFormStatus } from "react-dom";
import { useFormPending } from "@/components/action-form";

export function SubmitButton({
  children,
  pendingLabel,
  className = "btn btn-ink",
  style,
  disabled = false,
  pending: pendingProp = false,
}: {
  children: React.ReactNode;
  pendingLabel?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  /** Extra disable condition on top of the form's own pending state (e.g. a
   *  client-side validation error that should block submission). */
  disabled?: boolean;
  pending?: boolean;
}) {
  const { pending: statusPending } = useFormStatus();
  const contextPending = useFormPending();
  const pending = pendingProp || statusPending || contextPending;
  return (
    <button type="submit" className={className} style={style} disabled={pending || disabled} aria-busy={pending}>
      {pending && pendingLabel ? pendingLabel : children}
    </button>
  );
}
