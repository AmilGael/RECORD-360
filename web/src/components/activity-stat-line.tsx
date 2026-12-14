"use client";

import { Fragment } from "react";
import type { Dict } from "@/i18n/dictionaries";
import type { ActivityStatCounts } from "@/lib/activity/aggregate";
import type { ActivitySheetKind, ActivityTruncatedFlags } from "@/lib/activity/types";

type StatEntry = {
  kind: ActivitySheetKind;
  count: number;
  label: string;
  accent?: boolean;
};

function formatCountLabel(count: number, one: string, many: string, truncated?: boolean): string {
  if (truncated) return many.replace("{count}", `${count}+`);
  return count === 1 ? one : many.replace("{count}", String(count));
}

export function ActivityStatLine({
  counts,
  truncated,
  activeSheet,
  onOpenSheet,
  t,
}: {
  counts: ActivityStatCounts;
  truncated?: ActivityTruncatedFlags;
  activeSheet: ActivitySheetKind | null;
  onOpenSheet: (kind: ActivitySheetKind) => void;
  t: Dict["activity"];
}) {
  const unreadText =
    counts.unread > 0 && truncated?.any ? `${counts.unread}+` : String(counts.unread);
  const items: StatEntry[] = [
    {
      kind: "unread",
      count: counts.unread,
      label: t.statUnread.replace("{count}", unreadText),
      accent: counts.unread > 0,
    },
    {
      kind: "registro",
      count: counts.registro,
      label: formatCountLabel(
        counts.registro,
        t.statEntriesOne,
        t.statEntries,
        truncated?.byKind.registro,
      ),
    },
    {
      kind: "solicitud",
      count: counts.solicitud,
      label: formatCountLabel(
        counts.solicitud,
        t.statRequestsOne,
        t.statRequests,
        truncated?.byKind.solicitud,
      ),
    },
    {
      kind: "documento",
      count: counts.documento,
      label: formatCountLabel(
        counts.documento,
        t.statPlansOne,
        t.statPlans,
        truncated?.byKind.documento,
      ),
    },
    {
      kind: "firma",
      count: counts.firma,
      label: formatCountLabel(
        counts.firma,
        t.statSignaturesOne,
        t.statSignatures,
        truncated?.byKind.firma,
      ),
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
