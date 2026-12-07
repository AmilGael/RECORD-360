"use client";
import { useState } from "react";
import type { PartidaCard } from "@/lib/partida/card-model";

export type PartidaCardGridT = {
  recordsOne: string; recordsMany: string; noActivity: string;
  statusNotStarted: string; statusInProgress: string; statusConcluded: string;
  aging7: string; aging14: string;
  dueLabel: string; overdue: string;
  groupNotStarted: string; groupConcluded: string;
};

/** Beyond this many partidas in a bloque, each one is a one-line row instead of a card. */
export const ROW_LAYOUT_THRESHOLD = 12;

const STATUS_CLASS = { concluded: "is-concluded", inProgress: "is-active", notStarted: "is-pending" } as const;

export type PartidaGroupKey = "inProgress" | "notStarted" | "concluded";

/** Display order: work under way first, then what has not begun, then what is done. */
const GROUP_ORDER: PartidaGroupKey[] = ["inProgress", "notStarted", "concluded"];

/** Splits cards by status in display order, dropping empty groups. Keeps each group's incoming order. */
export function groupPartidaCards(cards: PartidaCard[]): { key: PartidaGroupKey; cards: PartidaCard[] }[] {
  return GROUP_ORDER
    .map((key) => ({ key, cards: cards.filter((c) => c.status === key) }))
    .filter((g) => g.cards.length > 0);
}

/**
 * Whether the Concluidas group starts open: whenever a search or filter is
 * active (its matches must not hide), or the open partida (?p=) is in it.
 */
export function concludedStartsOpen(cards: PartidaCard[], selectedId: string | undefined, searchActive: boolean): boolean {
  return searchActive || (selectedId !== undefined && cards.some((c) => c.status === "concluded" && c.id === selectedId));
}

/**
 * The bloque workspace's partidas, grouped by status. Each partida is one
 * button (it opens the preview), named after the partida so the list reads by
 * name first. State is written out as text; the band and accent edge only
 * repeat it. Up to ROW_LAYOUT_THRESHOLD partidas they are cards; beyond that,
 * one-line rows. The grid shows one bloque, named in its header, so items don't.
 */
export function PartidaCardGrid({
  cards, selectedId, onSelect, emptyLabel, t, cardRef, searchActive = false,
  compact = cards.length > ROW_LAYOUT_THRESHOLD,
}: {
  cards: PartidaCard[];
  selectedId?: string;
  onSelect: (id: string) => void;
  /** Shown instead of an empty grid: no partidas in the bloque, or no match for the search. */
  emptyLabel: string;
  t: PartidaCardGridT;
  /** Lets the workspace return focus to the card that opened the preview. */
  cardRef?: (id: string, el: HTMLButtonElement | null) => void;
  /** A search or filter is narrowing the list. */
  searchActive?: boolean;
  /** One-line rows instead of cards. Decided by the bloque's size, not by the search. */
  compact?: boolean;
}) {
  const forcedOpen = concludedStartsOpen(cards, selectedId, searchActive);
  // The user's own choice and the forced state are kept apart: a search or
  // the open partida holds the group open, and clearing it returns the group
  // to what the user had. React owns `open`; the summary's click is the only
  // way it changes, so there is no async toggle event to fall out of step.
  const [userOpen, setUserOpen] = useState(false);
  const concludedOpen = forcedOpen || userOpen;

  if (cards.length === 0) return <p className="partida-grid-empty">{emptyLabel}</p>;

  const statusText = { concluded: t.statusConcluded, inProgress: t.statusInProgress, notStarted: t.statusNotStarted };
  const groupText = { inProgress: t.statusInProgress, notStarted: t.groupNotStarted, concluded: t.groupConcluded };

  const list = (items: PartidaCard[]) => (
    <ul className={`partida-grid${compact ? " is-rows" : ""}`}>
      {items.map((c) => {
        const selected = c.id === selectedId;
        const records = c.recordCount === 1 ? t.recordsOne : t.recordsMany.replace("{count}", String(c.recordCount));
        const aging = c.aging === "aging7" || c.aging === "aging14";
        return (
          <li key={c.id} className={`partida-card${compact ? " is-row" : ""}${selected ? " is-selected" : ""}${c.aging === "aging14" ? " is-aging-14" : ""}`}>
            <button
              type="button"
              className="partida-card-btn"
              aria-pressed={selected}
              aria-label={`${c.name} · ${c.progressPct}%`}
              title={c.name}
              data-partida-id={c.id}
              onClick={() => onSelect(c.id)}
              ref={cardRef ? (el) => cardRef(c.id, el) : undefined}
            >
              <span className="partida-card-body">
                <span className="partida-card-name">{c.name}</span>
                {!compact && c.recordCount > 0 && (
                  <span className="partida-card-meta mono">
                    <span>{records}</span>
                    <span className="sep" aria-hidden="true">·</span>
                    <span className={c.aging === "aging7" ? "is-aging-7" : undefined}>{c.lastUpdated ?? t.noActivity}</span>
                  </span>
                )}
                <span className="partida-card-status">
                  <span className={`state-badge ${STATUS_CLASS[c.status]}`}>{statusText[c.status]}</span>
                  <span className="mono tabular">{c.progressPct}%</span>
                  {aging && (
                    <span className={`aging-mark is-${c.aging === "aging14" ? "14" : "7"}`}>
                      {c.aging === "aging14" ? t.aging14 : t.aging7}
                    </span>
                  )}
                  {c.due && <span className="mono partida-card-due">{t.dueLabel}: {c.due.date}</span>}
                  {c.due?.overdue && <span className="pending-status is-overdue">{t.overdue}</span>}
                  {!compact && c.tags.map((name) => <span key={name} className="chip">{name}</span>)}
                </span>
              </span>
              <span className="partida-card-track" aria-hidden="true" />
              <span
                className={`partida-card-band${c.status === "concluded" ? " is-done" : ""}`}
                style={{ width: `${c.progressPct}%` }}
                aria-hidden="true"
              />
            </button>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="partida-groups">
      {groupPartidaCards(cards).map((g) => {
        const label = `${groupText[g.key]} (${g.cards.length})`;
        if (g.key === "concluded") {
          return (
            <details
              key={g.key}
              className="partida-group is-concluded"
              open={concludedOpen}
            >
              <summary
                className="partida-group-title kicker"
                onClick={(e) => {
                  e.preventDefault();
                  // While a search or the open partida holds the group open, the click
                  // changes nothing: it must not flip the choice kept for afterwards.
                  if (!forcedOpen) setUserOpen(!userOpen);
                }}
              >
                {label}
              </summary>
              {list(g.cards)}
            </details>
          );
        }
        return (
          <section key={g.key} className="partida-group">
            <h2 className="partida-group-title kicker">{label}</h2>
            {list(g.cards)}
          </section>
        );
      })}
    </div>
  );
}
