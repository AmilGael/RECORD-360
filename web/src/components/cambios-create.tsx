"use client";
import { useActionState, useEffect, useId, useRef } from "react";
import { createChangeRequest, type CreateChangeRequestState } from "@/app/actions/cambios";
import { ClipboardPlus } from "@/components/icons";
import { FileField } from "@/components/file-field";
import type { Lang } from "@/i18n/dictionaries";
import { LocaleDateTimeInput } from "@/components/locale-date-input";
import { datetimeLocalToIso, useDatetimeLocalMin } from "@/lib/time/local-input";
import { GpsStatus, type GpsCopy } from "@/components/gps-status";
import { useGpsFix } from "@/components/use-gps-fix";

type T = {
  new: string; fieldTitle: string; fieldDescription: string; optional: string; fieldPartidas: string;
  fieldReminder: string; fieldReminderPlaceholder: string;
  requiredMark: string; requiredHelp: string;
  evidence: string; attach: string;
  kindLabel: string; kindChange: string; kindAlert: string;
  severityLabel: string; severityImportant: string; severityCritical: string;
  gps: GpsCopy; gpsRequired: string;
};

const INITIAL: CreateChangeRequestState = { status: "idle" };

function RequiredMark({ label }: { label: string }) {
  return <abbr className="cr-required" title={label}>*</abbr>;
}

export function CambiosCreate({ projectId, segments, fixedSegment, t, lang, futureMessage, onSuccess }: {
  projectId: string;
  segments: { id: string; name: string }[];
  fixedSegment?: { id: string; name: string };
  t: T;
  lang: Lang;
  futureMessage: string;
  /** Called once a request is created (the side sheet closes on it). */
  onSuccess?: () => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  // Read through a ref so a new callback each render cannot re-run the
  // success effect (and reset the form a second time).
  const onSuccessRef = useRef(onSuccess);
  useEffect(() => {
    onSuccessRef.current = onSuccess;
  });
  const gps = useGpsFix();
  const { coords, reset: resetGps } = gps;
  const [state, formAction, pending] = useActionState(createChangeRequest, INITIAL);
  const reminderMin = useDatetimeLocalMin();
  // The datetime-local value is device wall time; turn it into an instant here,
  // where the device zone is known. Without JS the raw value still posts and
  // the server reads it in APP_TIME_ZONE.
  const submit = (fd: FormData) => {
    const iso = datetimeLocalToIso(String(fd.get("reminderDueAt") ?? ""));
    if (iso) fd.set("reminderDueAt", iso);
    formAction(fd);
  };

  // A solicitud needs a location (WS5 §6): submit waits for a fix, and the
  // server validates it again (lib/cambios/validate.ts).
  useEffect(() => {
    if (state.status !== "success") return;
    // In the side sheet the form closes now: a fresh GPS fix for a next
    // request would start and be thrown away, so skip the reset.
    if (onSuccessRef.current) {
      onSuccessRef.current();
      return;
    }
    formRef.current?.reset();
    resetGps();
  }, [state, resetGps]);

  const titleId = useId();
  const descriptionId = useId();
  const segmentsId = useId();
  const reminderId = useId();
  const canSubmit = gps.state === "acquired" && coords !== null && !pending;
  const gpsFailed = gps.state !== "idle" && gps.state !== "acquiring" && gps.state !== "acquired";

  return (
    <form
      ref={formRef}
      action={submit}
      {...gps.startProps}
      className="card"
      style={{ padding: 16, marginBottom: 20 }}
    >
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="gpsLat" value={coords?.lat ?? ""} />
      <input type="hidden" name="gpsLng" value={coords?.lng ?? ""} />
      <p className="text-steel cr-required-help">{t.requiredHelp}</p>

      {state.status === "error" && (
        <p role="alert" style={{ background: "color-mix(in srgb, var(--accent) 8%, transparent)", border: "1px solid var(--accent)", color: "var(--accent-text, var(--accent-deep))", padding: "8px 11px", borderRadius: "var(--radius-sm)", fontSize: "0.84rem", marginBottom: 10 }}>
          {state.message}
        </p>
      )}

      <div className="form-label" style={{ marginBottom: 4 }}>{t.kindLabel} <RequiredMark label={t.requiredMark} /></div>
      <div role="radiogroup" aria-label={t.kindLabel} style={{ display: "flex", gap: 16, marginBottom: 10, fontSize: "0.84rem" }}>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input type="radio" name="kind" value="CHANGE" required /> {t.kindChange}
        </label>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input type="radio" name="kind" value="ALERT" required /> {t.kindAlert}
        </label>
      </div>

      <div className="form-label" style={{ marginBottom: 4 }}>{t.severityLabel} <RequiredMark label={t.requiredMark} /></div>
      <div role="radiogroup" aria-label={t.severityLabel} style={{ display: "flex", gap: 16, marginBottom: 10, fontSize: "0.84rem" }}>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input type="radio" name="severity" value="IMPORTANT" required /> {t.severityImportant}
        </label>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input type="radio" name="severity" value="CRITICAL" required /> {t.severityCritical}
        </label>
      </div>

      <div className="form-group" style={{ marginBottom: 10 }}>
        <label className="form-label" htmlFor={titleId}>{t.fieldTitle} <RequiredMark label={t.requiredMark} /></label>
        <input id={titleId} name="title" required placeholder={t.fieldTitle} className="input" />
      </div>
      <div className="form-group" style={{ marginBottom: 10 }}>
        <label className="form-label" htmlFor={descriptionId}>{t.fieldDescription} {t.optional}</label>
        <textarea id={descriptionId} name="description" rows={2} placeholder={t.fieldDescription} className="input" style={{ resize: "vertical" }} />
      </div>
      {fixedSegment ? (
        <>
          <div className="form-label" style={{ marginBottom: 4 }}>{t.fieldPartidas}</div>
          <input type="hidden" name="segmentIds" value={fixedSegment.id} />
          <div className="input" style={{ marginBottom: 10, background: "var(--paper-3)" }}>
            {fixedSegment.name}
          </div>
        </>
      ) : (
        <>
          <label className="form-label" htmlFor={segmentsId} style={{ marginBottom: 4 }}>{t.fieldPartidas} <RequiredMark label={t.requiredMark} /></label>
          <select id={segmentsId} name="segmentIds" multiple required className="input" style={{ marginBottom: 10, minHeight: 90 }}>
            {segments.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </>
      )}
      <div className="form-group" style={{ marginBottom: 10 }}>
        <label className="form-label" htmlFor={reminderId}>{t.fieldReminder} <RequiredMark label={t.requiredMark} /></label>
        <LocaleDateTimeInput
          id={reminderId}
          name="reminderDueAt"
          lang={lang}
          required
          min={reminderMin}
          futureMessage={futureMessage}
          className="input"
        />
      </div>
      <GpsStatus state={gps.state} t={t.gps} onRetry={gps.acquire} />
      {gpsFailed && <p className="text-steel" style={{ fontSize: "0.8rem", marginBottom: 10 }}>{t.gpsRequired}</p>}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <FileField name="evidence" multiple accept="image/jpeg,image/png,image/webp,image/gif" label={t.attach} />
        <button type="submit" className="btn btn-accent" style={{ marginLeft: "auto" }} disabled={!canSubmit} aria-busy={pending}>
          <ClipboardPlus size={12} style={{ verticalAlign: -1, marginRight: 5 }} />{t.new}
        </button>
      </div>
    </form>
  );
}
