"use client";

import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import { createProjectForm } from "@/app/actions/admin";
import { ActionForm } from "@/components/action-form";
import { FileField } from "@/components/file-field";
import { Plus } from "@/components/icons";
import { Sheet } from "@/components/sheet";
import { SubmitButton } from "@/components/submit-button";
import { useToast } from "@/components/ui/toast";

export type HomeCreateSheetCopy = {
  panelTitle: string;
  panelHint: string;
  requiredHint: string;
  newSite: string;
  newSiteDesc: string;
  siteNamePlaceholder: string;
  siteLocationPlaceholder: string;
  ownerLabel: string;
  ownerPlaceholder: string;
  coverLabel: string;
  chooseCover: string;
  coverHint: string;
  create: string;
  close: string;
  savedChanges: string;
};

type CreateState =
  | { status: "idle"; seq: number }
  | { status: "ok"; seq: number }
  | { status: "error"; message: string; seq: number };

async function runCreate(prev: CreateState, formData: FormData): Promise<CreateState> {
  const result = await createProjectForm(null, formData);
  const seq = prev.seq + 1;
  if (result?.error) return { status: "error", message: result.error, seq };
  return { status: "ok", seq };
}

export function HomeCreateSheet({
  t,
  triggerLabel,
  triggerClassName = "btn btn-accent",
}: {
  t: HomeCreateSheetCopy;
  triggerLabel?: string;
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [state, formAction, pending] = useActionState<CreateState, FormData>(runCreate, {
    status: "idle",
    seq: 0,
  });
  const handledSeq = useRef(0);
  const { toast } = useToast();

  // The error of an earlier attempt belongs to that attempt: reopening starts clean.
  const [staleSeq, setStaleSeq] = useState(0);
  const showError = state.status === "error" && state.seq !== staleSeq;
  const close = useCallback(() => setOpen(false), []);
  const openSheet = () => {
    setStaleSeq(state.seq);
    setOpen(true);
  };

  useEffect(() => {
    if (state.status !== "ok" || state.seq === handledSeq.current) return;
    handledSeq.current = state.seq;
    toast({ message: t.savedChanges, variant: "success" });
    setOpen(false);
    setFormKey((k) => k + 1);
  }, [state, t.savedChanges, toast]);

  return (
    <>
      <button
        type="button"
        className={triggerClassName}
        onClick={openSheet}
      >
        <Plus size={15} />
        <span>{triggerLabel ?? t.panelTitle}</span>
      </button>

      <Sheet
        open={open}
        onClose={close}
        title={t.panelTitle}
        subtitle={t.panelHint}
        closeLabel={t.close}
      >
        <ActionForm key={formKey} onAction={formAction} pending={pending} className="flex flex-col gap-4">
          <p className="text-[0.8rem] text-[var(--steel)] m-0">{t.requiredHint}</p>

          {showError && state.status === "error" && (
            <p role="alert" className="form-error m-0">
              {state.message}
            </p>
          )}

          <div className="form-group m-0">
            <label className="form-label" htmlFor="dash-name">
              {t.newSite} *
            </label>
            <input
              id="dash-name"
              name="name"
              placeholder={t.siteNamePlaceholder}
              required
              className="input w-full mt-1"
            />
          </div>

          <div className="form-group m-0">
            <label className="form-label" htmlFor="dash-desc">
              {t.newSiteDesc}
            </label>
            <input
              id="dash-desc"
              name="description"
              placeholder={t.siteLocationPlaceholder}
              className="input w-full mt-1"
            />
          </div>

          <div className="form-group m-0">
            <label className="form-label" htmlFor="dash-owner">
              {t.ownerLabel}
            </label>
            <input
              id="dash-owner"
              name="ownerName"
              placeholder={t.ownerPlaceholder}
              className="input w-full mt-1"
            />
          </div>

          <div className="form-group m-0">
            <label className="form-label" htmlFor="dash-cover">
              {t.coverLabel}
            </label>
            <div className="mt-1">
              <FileField
                id="dash-cover"
                name="cover"
                accept="image/jpeg,image/png,image/webp"
                label={t.chooseCover}
              />
            </div>
            <p className="mono text-[0.75rem] text-[var(--steel)] mt-1.5 mb-0">
              {t.coverHint}
            </p>
          </div>

          <SubmitButton className="btn btn-accent w-full mt-2">
            {t.create}
          </SubmitButton>
        </ActionForm>
      </Sheet>
    </>
  );
}
