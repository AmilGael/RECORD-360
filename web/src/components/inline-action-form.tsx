"use client";
import { useActionState, useEffect, useRef } from "react";
import { ActionForm } from "@/components/action-form";
import type { FormError } from "@/lib/errors/form-result";

type InlineState = { error: string | null; okSeq: number };

/**
 * A form whose action returns a sentence instead of throwing. Preserves user
 * input on error and resets on success; children may stay server-rendered and
 * `<SubmitButton>` / `<FileField>` still see pending state via `ActionForm`.
 */
export function InlineActionForm({
  action,
  children,
  className,
  style,
}: {
  action: (prev: FormError | null, formData: FormData) => Promise<FormError | null>;
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const handledOkSeq = useRef(0);
  const [state, formAction, pending] = useActionState<InlineState, FormData>(
    async (prev, formData) => {
      const result = await action(prev.error ? { error: prev.error } : null, formData);
      if (result?.error) return { error: result.error, okSeq: prev.okSeq };
      return { error: null, okSeq: prev.okSeq + 1 };
    },
    { error: null, okSeq: 0 },
  );

  useEffect(() => {
    if (state.okSeq === handledOkSeq.current) return;
    handledOkSeq.current = state.okSeq;
    formRef.current?.reset();
  }, [state.okSeq]);

  return (
    <ActionForm ref={formRef} onAction={formAction} pending={pending} className={className} style={style}>
      {state.error && <p role="alert" className="form-error">{state.error}</p>}
      {children}
    </ActionForm>
  );
}
