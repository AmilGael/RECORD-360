"use client";
import type { GpsState } from "@/lib/ui/gps";
import type { Dict } from "@/i18n/dictionaries";
import { Pin, AlertCircle } from "@/components/icons";

export type GpsCopy = Dict["gps"];

/** Where the record's location stands, before it is submitted. */
export function GpsStatus({ state, t, onRetry }: { state: GpsState; t: GpsCopy; onRetry: () => void }) {
  if (state === "idle") return null;
  if (state === "acquiring" || state === "acquired") {
    return (
      <div role="status" className={`gps-status${state === "acquired" ? " is-ready" : ""}`}>
        <Pin size={14} />
        <span>{state === "acquired" ? t.ready : t.acquiring}</span>
      </div>
    );
  }
  return (
    <div role="status" className="gps-status is-missing">
      <AlertCircle size={14} />
      <span>
        <strong>{t.none}</strong> · {t.reasons[state]}
      </span>
      <button type="button" className="btn btn-ghost btn-sm gps-status-retry" onClick={onRetry}>{t.retry}</button>
    </div>
  );
}
