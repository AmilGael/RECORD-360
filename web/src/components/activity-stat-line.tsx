"use client";

import { Fragment } from "react";
import type { Dict } from "@/i18n/dictionaries";
import type { ActivitySheetKind, ActivitySummaryCounts } from "@/lib/activity/types";

type StatEntry = {
  kind: ActivitySheetKind;
  count: number;
  label: string;
  accent?: boolean;
};

function formatCountLabel(count: number, one: string, many: string): string {
  return count === 1 ? one : many.replace("{count}", String(count));
}

export function ActivityStatLine({
  summary,
  activeSheet,
  onOpenSheet,
  t,
}: {
  summary: ActivitySummaryCounts;
  activeSheet: ActivitySheetKind | null;
  onOpenSheet: (kind: ActivitySheetKind) => void;
  t: Dict["activity"];
}) {
  const items: StatEntry[] = [
    {
      kind: "unread",
      count: summary.unread,
      label: t.statUnread.replace("{count}", String(summary.unread)),
      accent: summary.unread > 0,
    },
    {
      kind: "registro",
      count: summary.byKind.registro,
      label: formatCountLabel(summary.byKind.registro, t.statEntriesOne, t.statEntries),
    },
    {
      kind: "solicitud",
      count: summary.byKind.solicitud,
      label: formatCountLabel(summary.byKind.solicitud, t.statRequestsOne, t.statRequests),
    },
    {
      kind: "documento",
      count: summary.byKind.documento,
      label: formatCountLabel(summary.byKind.documento, t.statPlansOne, t.statPlans),
    },
    {
      kind: "firma",
      count: summary.byKind.firma,
      label: formatCountLabel(summary.byKind.firma, t.statSignaturesOne, t.statSignatures),
    },
  ];

  return (
    <div className="activity-stat-line mono tabular" role="group" aria-label={t.statLineLabel}>
      {items.map((item, idx) => {
        const isActive = activeSheet === item.kind;
        const isZero = item.count === 0;
        return (
          <Fragment key={item.kind}>
            {idx > 0 && (
              <span className="activity-stat-sep" aria-hidden="true">
                ·
              </span>
            )}
            {isZero ? (
              <span className="activity-stat-item is-zero">{item.label}</span>
            ) : (
              <button
                type="button"
                className={`activity-stat-item is-clickable${item.accent ? " is-accent" : ""}${isActive ? " is-active" : ""}`}
                aria-pressed={isActive}
                onClick={() => onOpenSheet(item.kind)}
              >
                {item.accent && <span className="activity-unread-dot" aria-hidden="true" />}
                <span>{item.label}</span>
              </button>
            )}
          </Fragment>
        );
      })}
    </div>
  );
}
