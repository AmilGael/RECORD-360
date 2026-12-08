"use client";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { createChangeRequest, type CreateChangeRequestState } from "@/app/actions/cambios";
import { ActionForm } from "@/components/action-form";
import { ClipboardPlus } from "@/components/icons";
import { FileField } from "@/components/file-field";
import type { Lang } from "@/i18n/dictionaries";
import { LocaleDateTimeInput } from "@/components/locale-date-input";
import { datetimeLocalToIso, useDatetimeLocalMin } from "@/lib/time/local-input";
import { GpsStatus, type GpsCopy } from "@/components/gps-status";
import { useGpsFix } from "@/components/use-gps-fix";
import { MultiSelect } from "@/components/ui/select";
import { RadioCardGroup } from "@/components/ui/segmented-control";
import { useToast } from "@/components/ui/toast";

type T = {
  new: string;
  fieldTitle: string;
  fieldDescription: string;
  optional: string;
  fieldPartidas: string;
  fieldReminder: string;
  requiredMark: string;
  requiredHelp: string;
  evidence: string;
  attach: string;
  kindLabel: string;
  kindChange: string;
  kindAlert: string;
  severityLabel: string;
  severityImportant: string;
  severityCritical: string;
  gps: GpsCopy;
  gpsRequired: string;
  savedChanges: string;
  noResults: string;
  removeItem: string;
  segmentRequired: string;
};

const INITIAL: CreateChangeRequestState = { status: "idle" };

function RequiredMark({ label }: { label: string }) {
  return <abbr className="cr-required" title={label}>*</abbr>;
}

export function CambiosCreate({
  projectId,
  segments,
  fixedSegment,
  t,
  lang,
  futureMessage,
  onSuccess,
}: {
  projectId: string;
  segments: { id: string; name: string }[];
  fixedSegment?: { id: string; name: string };
  t: T;
  lang: Lang;
  futureMessage: string;
  /** Called once a request is created (the side sheet closes on it). */
  onSuccess?: () => void;
}) {
  const { toast } = useToast();
  const formRef = useRef<HTMLFormElement>(null);
  const toastRef = useRef(toast);
  // Read through a ref so a new callback each render cannot re-run the
  // success effect (and reset the form a second time).
  const onSuccessRef = useRef(onSuccess);
  useEffect(() => {
    onSuccessRef.current = onSuccess;
    toastRef.current = toast;
  });

  const [kind, setKind] = useState<string>("");
  const [severity, setSeverity] = useState<string>("");
  const [selectedSegments, setSelectedSegments] = useState<string[]>([]);

  const gps = useGpsFix();
  const { coords, reset: resetGps } = gps;
  const [state, formAction, pending] = useActionState(createChangeRequest, INITIAL);
  const reminderMin = useDatetimeLocalMin();
  // The datetime-local value is device wall time; turn it into an instant here,
  // where the device zone is known. Without JS the raw value still posts and
  // the server reads it in APP_TIME_ZONE.
  const [segmentError, setSegmentError] = useState<string | null>(null);
  const prepareFormData = (fd: FormData) => {
    if (!fixedSegment && selectedSegments.length === 0) {
      setSegmentError(t.segmentRequired);
      return false as const;
    }
    setSegmentError(null);
    const iso = datetimeLocalToIso(String(fd.get("reminderDueAt") ?? ""));
    if (iso) fd.set("reminderDueAt", iso);
    return fd;
  };

  // A solicitud needs a location (WS5 §6): submit waits for a fix, and the
  // server validates it again (lib/cambios/validate.ts).
  useEffect(() => {
    if (state.status !== "success") return;
    toastRef.current({ message: t.savedChanges, variant: "success" });
    // In the side sheet the form closes now: a fresh GPS fix for a next
    // request would start and be thrown away, so skip the reset.
    if (onSuccessRef.current) {
      onSuccessRef.current();
      return;
    }
    formRef.current?.reset();
    setKind("");
    setSeverity("");
    setSelectedSegments([]);
    resetGps();
  }, [state, resetGps, t.savedChanges]);

  const titleId = useId();
  const descriptionId = useId();
  const segmentsId = useId();
  const reminderId = useId();
  const canSubmit = gps.state === "acquired" && coords !== null && !pending;
  const gpsFailed = gps.state !== "idle" && gps.state !== "acquiring" && gps.state !== "acquired";

  return (
    <ActionForm
      ref={formRef}
      onAction={formAction}
      pending={pending}
      transform={prepareFormData}
      {...gps.startProps}
      className="flex flex-col gap-3.5"
    >
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="gpsLat" value={coords?.lat ?? ""} />
      <input type="hidden" name="gpsLng" value={coords?.lng ?? ""} />
      <p className="cr-required-help m-0">{t.requiredHelp}</p>

      {(state.status === "error" || segmentError) && (
        <p role="alert" className="form-error m-0">
          {segmentError ?? (state.status === "error" ? state.message : "")}
        </p>
      )}

      <div className="form-group">
        <div className="form-label">
          {t.kindLabel} <RequiredMark label={t.requiredMark} />
        </div>
        <RadioCardGroup
          name="kind"
          columns={2}
          required
          ariaLabel={t.kindLabel}
          value={kind}
          onChange={setKind}
          options={[
            { value: "CHANGE", title: t.kindChange },
            { value: "ALERT", title: t.kindAlert },
          ]}
        />
      </div>

      <div className="form-group">
        <div className="form-label">
          {t.severityLabel} <RequiredMark label={t.requiredMark} />
        </div>
        <RadioCardGroup
          name="severity"
          columns={2}
          required
          ariaLabel={t.severityLabel}
          value={severity}
          onChange={setSeverity}
          options={[
            {
              value: "IMPORTANT",
              title: (
                <span className="severity-chip is-important">
                  <span className="severity-dot" aria-hidden="true" />
                  {t.severityImportant}
                </span>
              ),
            },
            {
              value: "CRITICAL",
              title: (
                <span className="severity-chip is-critical">
                  <span className="severity-dot" aria-hidden="true" />
                  {t.severityCritical}
                </span>
              ),
            },
          ]}
        />
      </div>

      <div className="form-group">
        <label className="form-label" htmlFor={titleId}>
          {t.fieldTitle} <RequiredMark label={t.requiredMark} />
        </label>
        <input id={titleId} name="title" required placeholder={t.fieldTitle} className="input w-full" />
      </div>

      <div className="form-group">
        <label className="form-label" htmlFor={descriptionId}>
          {t.fieldDescription} {t.optional}
        </label>
        <textarea
          id={descriptionId}
          name="description"
          rows={3}
          placeholder={t.fieldDescription}
          className="input w-full"
        />
      </div>

      {fixedSegment ? (
        <div className="form-group">
          <div className="form-label">{t.fieldPartidas}</div>
          <input type="hidden" name="segmentIds" value={fixedSegment.id} />
          <div className="input bg-[var(--paper-3)] text-[var(--ink-soft)]">
            {fixedSegment.name}
          </div>
        </div>
      ) : (
        <div className="form-group">
          <label className="form-label" htmlFor={segmentsId}>
            {t.fieldPartidas} <RequiredMark label={t.requiredMark} />
          </label>
          <MultiSelect
            id={segmentsId}
            name="segmentIds"
            values={selectedSegments}
            onChange={(next) => {
              setSelectedSegments(next);
              if (next.length > 0) setSegmentError(null);
            }}
            options={segments.map((s) => ({ value: s.id, label: s.name }))}
            placeholder={t.fieldPartidas}
            searchPlaceholder={t.fieldPartidas}
            emptyText={t.noResults}
            required
            nativeRequired={false}
            ariaLabel={t.fieldPartidas}
            removeLabel={t.removeItem}
          />
        </div>
      )}

      <div className="form-group">
        <label className="form-label" htmlFor={reminderId}>
          {t.fieldReminder} <RequiredMark label={t.requiredMark} />
        </label>
        <LocaleDateTimeInput
          id={reminderId}
          name="reminderDueAt"
          lang={lang}
          required
          min={reminderMin}
          futureMessage={futureMessage}
          className="input w-full"
        />
      </div>

      <GpsStatus state={gps.state} t={t.gps} onRetry={gps.acquire} />
      {gpsFailed && <p className="text-steel text-xs m-0">{t.gpsRequired}</p>}

      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[var(--line)]">
        <FileField
          name="evidence"
          multiple
          accept="image/jpeg,image/png,image/webp,image/gif"
          label={t.attach}
        />
        <button
          type="submit"
          className="btn btn-accent ml-auto"
          disabled={!canSubmit}
          aria-busy={pending}
        >
          <ClipboardPlus size={14} />
          <span>{t.new}</span>
        </button>
      </div>
    </ActionForm>
  );
}
