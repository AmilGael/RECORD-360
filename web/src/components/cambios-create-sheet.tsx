"use client";
import { useActionState, useId, useRef, useState, type ComponentProps } from "react";
import { resolveChangeRequestForm } from "@/app/actions/cambios";
import { ActionForm } from "@/components/action-form";
import { CambiosCreate } from "@/components/cambios-create";
import { CreateSheet } from "@/components/create-sheet";
import { CheckCircle, ClipboardPlus, X } from "@/components/icons";
import { MediaLightbox } from "@/components/ui/media-lightbox";
import { useToast } from "@/components/ui/toast";
import type { FormError } from "@/lib/errors/form-result";

/** "Nueva solicitud": the request form in the side sheet, closed once the request exists. */
export function CambiosCreateSheet({
  closeLabel,
  ...form
}: Omit<ComponentProps<typeof CambiosCreate>, "onSuccess"> & { closeLabel: string }) {
  return (
    <CreateSheet
      label={form.t.new}
      closeLabel={closeLabel}
      triggerIcon={<ClipboardPlus size={14} />}
    >
      {(close) => <CambiosCreate {...form} onSuccess={close} />}
    </CreateSheet>
  );
}

export function CambioEvidenceGallery({
  attachments,
  evidenceLabel,
  labels,
}: {
  attachments: { id: string; url: string }[];
  evidenceLabel: string;
  labels: {
    close: string;
    prev: string;
    next: string;
    open: string;
    download: string;
    zoomIn: string;
    zoomOut: string;
  };
}) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const items = attachments.map((a, i) => ({
    url: a.url,
    kind: "image" as const,
    caption: `${evidenceLabel} ${i + 1}`,
  }));

  return (
    <>
      <div className="record-media-grid mt-1">
        {attachments.map((a, i) => (
          <button
            key={a.id}
            type="button"
            className="record-media-tile"
            onClick={() => setOpenIndex(i)}
            aria-label={`${evidenceLabel} ${i + 1}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={a.url} alt={`${evidenceLabel} ${i + 1}`} loading="lazy" decoding="async" />
          </button>
        ))}
      </div>
      <MediaLightbox
        items={items}
        index={openIndex}
        onClose={() => setOpenIndex(null)}
        onIndexChange={setOpenIndex}
        closeLabel={labels.close}
        prevLabel={labels.prev}
        nextLabel={labels.next}
        openLabel={labels.open}
        downloadLabel={labels.download}
        zoomInLabel={labels.zoomIn}
        zoomOutLabel={labels.zoomOut}
      />
    </>
  );
}

export function CambioResolutionForm({
  changeRequestId,
  t,
}: {
  changeRequestId: string;
  t: {
    resolutionNoteLabel: string;
    resolutionNotePlaceholder: string;
    integrate: string;
    reject: string;
    managerOnly: string;
    savedChanges: string;
  };
}) {
  const { toast } = useToast();
  const noteId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const decisionRef = useRef<"INTEGRATE" | "REJECT">("INTEGRATE");

  const [state, formAction, pending] = useActionState<FormError | null, FormData>(
    async (prev, fd) => {
      if (!fd.get("action")) fd.set("action", decisionRef.current);
      const res = await resolveChangeRequestForm(prev, fd);
      if (!res) {
        formRef.current?.reset();
        toast({ message: t.savedChanges, variant: "success" });
      }
      return res;
    },
    null,
  );

  return (
    <ActionForm ref={formRef} onAction={formAction} pending={pending} className="cr-actions">
      <input type="hidden" name="changeRequestId" value={changeRequestId} />

      {state?.error && (
        <p role="alert" className="form-error m-0">
          {state.error}
        </p>
      )}

      <div className="form-group">
        <label htmlFor={noteId} className="form-label">
          {t.resolutionNoteLabel}
        </label>
        <textarea
          id={noteId}
          name="resolutionNote"
          required
          rows={3}
          className="input w-full"
          placeholder={t.resolutionNotePlaceholder}
          disabled={pending}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="cr-decision-buttons">
          <button
            type="submit"
            name="action"
            value="INTEGRATE"
            className="btn btn-merged"
            disabled={pending}
            aria-busy={pending}
            onClick={() => {
              decisionRef.current = "INTEGRATE";
            }}
          >
            <CheckCircle size={15} />
            <span>{t.integrate}</span>
          </button>
          <button
            type="submit"
            name="action"
            value="REJECT"
            className="btn btn-danger-soft"
            disabled={pending}
            aria-busy={pending}
            onClick={() => {
              decisionRef.current = "REJECT";
            }}
          >
            <X size={15} />
            <span>{t.reject}</span>
          </button>
        </div>
        <span className="mono text-steel text-xs">{t.managerOnly}</span>
      </div>
    </ActionForm>
  );
}
