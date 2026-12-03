import type { Dict } from "@/i18n/dictionaries";

/**
 * The label bundle `CambiosList` takes. Both the Solicitudes tab and the
 * bloque workspace's Solicitudes space render that list, so the bundle is
 * built in one place.
 */
export function requestListLabels(t: Dict) {
  return {
    empty: t.changes.empty, emptyHint: t.changes.emptyHint, states: t.changes.states,
    new: t.changes.new, attach: t.changes.attach, fieldTitle: t.changes.fieldTitle, fieldDescription: t.changes.fieldDescription, optional: t.changes.optional,
    fieldPartidas: t.changes.fieldPartidas,
    fieldReminder: t.changes.fieldReminder, fieldReminderPlaceholder: t.changes.fieldReminderPlaceholder,
    requiredMark: t.changes.requiredMark, requiredHelp: t.changes.requiredHelp,
    holdOpen: t.changes.holdOpen, holdResolved: t.changes.holdResolved,
    holdResolvedUnknown: t.changes.holdResolvedUnknown,
    holdDeadline: t.changes.holdDeadline, holdNoDeadline: t.changes.holdNoDeadline,
    evidence: t.changes.evidence,
    kindLabel: t.requests.kindLabel, kindChange: t.requests.kindChange, kindAlert: t.requests.kindAlert,
    severityLabel: t.requests.severityLabel, severityImportant: t.requests.severityImportant, severityCritical: t.requests.severityCritical,
    gps: t.gps, gpsRequired: t.requests.gpsRequired,
    close: t.project.panelClose,
  };
}
