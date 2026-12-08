"use client";
import { useActionState, useId } from "react";
import { createPartidaForm, createSegmentForm } from "@/app/actions/admin";
import type { FormError } from "@/lib/errors/form-result";
import { ActionForm } from "@/components/action-form";
import { CreateSheet } from "@/components/create-sheet";
import { SubmitButton } from "@/components/submit-button";
import { Plus } from "@/components/icons";
import { LocaleDateInput } from "@/components/locale-date-input";
import type { Lang } from "@/i18n/dictionaries";

type FormAction = (prev: FormError | null, formData: FormData) => Promise<FormError | null>;

/**
 * A create form inside the side sheet. The action returns a sentence on
 * failure (a closed bloque, say), which is shown in the sheet; the sheet
 * closes only once the record exists.
 */
function SheetCreateForm({ action, close, children }: {
  action: FormAction;
  close: () => void;
  children: React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState<FormError | null, FormData>(async (prev, formData) => {
    const result = await action(prev, formData);
    if (!result) close();
    return result;
  }, null);
  return (
    <ActionForm onAction={formAction} pending={pending} className="grid gap-4">
      {state?.error && <p role="alert" className="form-error m-0">{state.error}</p>}
      {children}
    </ActionForm>
  );
}

/** "Nuevo bloque" on the obra overview. */
export function NewBloqueSheet({ projectId, t, triggerClassName = "card new-bloque-trigger" }: {
  projectId: string;
  /** The empty overview shows it as its primary button instead of a card. */
  triggerClassName?: string;
  t: { newBloque: string; newSegment: string; add: string; close: string };
}) {
  const nameId = useId();
  return (
    <CreateSheet
      label={t.newBloque}
      closeLabel={t.close}
      triggerClassName={triggerClassName}
      triggerIcon={<Plus size={14} />}
    >
      {(close) => (
        <SheetCreateForm action={createSegmentForm} close={close}>
          <input type="hidden" name="projectId" value={projectId} />
          <div className="form-group m-0">
            <label className="form-label" htmlFor={nameId}>{t.newSegment}</label>
            <input id={nameId} name="name" required placeholder={t.newSegment} className="input w-full" />
          </div>
          <SubmitButton className="btn btn-accent justify-self-start">{t.add}</SubmitButton>
        </SheetCreateForm>
      )}
    </CreateSheet>
  );
}

/** "Nueva partida" in the bloque workspace; the partida goes into `segmentName` when given. */
export function NewPartidaSheet({ projectId, segmentName, lang, t }: {
  projectId: string;
  segmentName: string | null;
  lang: Lang;
  t: { newPartidaButton: string; newPartida: string; add: string; close: string; dueDateLabel: string };
}) {
  const nameId = useId();
  const dueId = useId();
  return (
    <CreateSheet label={t.newPartidaButton} closeLabel={t.close} triggerIcon={<Plus size={14} />}>
      {(close) => (
        <SheetCreateForm action={createPartidaForm} close={close}>
          <input type="hidden" name="projectId" value={projectId} />
          {segmentName && <input type="hidden" name="segment" value={segmentName} />}
          <div className="form-group m-0">
            <label className="form-label" htmlFor={nameId}>{t.newPartida}</label>
            <input id={nameId} name="name" placeholder={t.newPartida} required className="input w-full" />
          </div>
          <div className="form-group m-0">
            <label className="form-label" htmlFor={dueId}>{t.dueDateLabel}</label>
            <LocaleDateInput id={dueId} name="dueDate" lang={lang} className="input w-full" />
          </div>
          <SubmitButton className="btn btn-accent justify-self-start">{t.add}</SubmitButton>
        </SheetCreateForm>
      )}
    </CreateSheet>
  );
}
