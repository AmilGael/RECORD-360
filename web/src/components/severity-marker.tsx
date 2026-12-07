import type { NotificationSeverity } from "@prisma/client";

export type SeverityLabels = { success: string; important: string; critical: string };

/**
 * Unified severity marker for notifications and pending items.
 * Uses AA-verified semantic CSS tokens (--state-active, --brass, --state-blocked)
 * instead of hardcoded hex values, and always pairs a dot mark with its text label.
 */
export function SeverityMarker({
  severity,
  t,
}: {
  severity: NotificationSeverity | null;
  t: SeverityLabels;
}) {
  if (!severity) return null;
  const variant =
    severity === "SUCCESS"
      ? "state-badge is-ready"
      : severity === "IMPORTANT"
        ? "severity-chip is-important"
        : "severity-chip is-critical";
  const label =
    severity === "SUCCESS" ? t.success : severity === "IMPORTANT" ? t.important : t.critical;

  return (
    <span className={variant}>
      <span className="severity-dot" aria-hidden="true" />
      {label}
    </span>
  );
}
