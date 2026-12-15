// Event key lists with no server imports, so client components can use them.
// events.ts re-exports everything here; server code may import either.
export const EVENT_KEYS = [
  "block.created",
  "block.closed",
  "block.reopened",
  "partida.created",
  "partida.completed",
  "partida.reopened",
  "partida.deleted",
  "request.created",
  "alert.created",
  "request.resolved",
  "request.rejected",
  "reminder.resolved",
  "user.archived",
  "informe.ready",
  "informe.failed",
  "supervision.created",
  "supervision.replied",
  "budget.imported",
] as const;

export type EventKey = (typeof EVENT_KEYS)[number];

// Activity a user may silence from Settings -> Notificaciones (in-app only).
// Not mutable, on purpose: request.created, alert.created and informe.failed
// need action; user.archived is an owner decision; informe.ready is the only
// signal that a background informe finished. Any CRITICAL-severity event
// arrives regardless of what is muted.
export const MUTABLE_EVENT_KEYS = [
  "block.created",
  "block.closed",
  "block.reopened",
  "partida.created",
  "partida.completed",
  "partida.reopened",
  "partida.deleted",
  "request.resolved",
  "request.rejected",
  "reminder.resolved",
  "supervision.created",
  "supervision.replied",
  "budget.imported",
] as const satisfies readonly EventKey[];

export type MutableEventKey = (typeof MUTABLE_EVENT_KEYS)[number];

export function isMutableEventKey(key: string): key is MutableEventKey {
  return (MUTABLE_EVENT_KEYS as readonly string[]).includes(key);
}
