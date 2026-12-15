// Notification text per reader. A row stores a finished Spanish title/body
// (history and fallback) plus messageKey + messageParams (raw data only).
// Readers re-render from the dictionary in their own language; rows without a
// key, with an unknown key, or with malformed params keep the stored text.
// Producers also build their Spanish text through renderNotificationMessage(...,
// "es"), so the stored text and the ES rendering cannot drift apart.
import { dictionaries, type Lang } from "@/i18n/dictionaries";
import { roleLabel } from "@/lib/format/role";
import type { ServerErrorKey } from "@/lib/errors/user-error";
import { foldForSearch } from "@/lib/text/fold";

export const MESSAGE_KEYS = [
  "partida.completed", "partida.reopened", "partida.created",
  "block.closed", "block.reopened", "block.created",
  "request.created", "alert.created", "request.resolved", "request.rejected",
  "reminder.resolved", "user.archived",
  "delete.partida", "delete.segment", "delete.project",
  "informe.ready", "informe.failed",
  "supervision.created", "supervision.replied",
  "budget.imported",
] as const;
export type MessageKey = (typeof MESSAGE_KEYS)[number];
export type MessageParams = Record<string, string | null>;
export type NotificationMessage = { title: string; body: string | null };

type Kind = "CHANGE" | "ALERT";
type Named = { name: string };
type Purged = { name: string; actor: string | null };
type RequestCreated = { kind: Kind; code: string; title: string };
type RequestResolution = RequestCreated & { note: string };
/** Exact params per key, so a producer cannot omit or null a required value. */
export type MessageParamsMap = {
  "partida.completed": Named; "partida.reopened": Named; "partida.created": Named;
  "block.closed": Named; "block.reopened": Named; "block.created": Named;
  "reminder.resolved": Named;
  "request.created": RequestCreated; "alert.created": RequestCreated;
  "request.resolved": RequestResolution; "request.rejected": RequestResolution;
  "user.archived": { name: string; role: string; project: string; actor: string };
  "delete.partida": Purged; "delete.segment": Purged; "delete.project": Purged;
  "informe.ready": { brief: string };
  "informe.failed": { error: ServerErrorKey };
  "supervision.created": { project: string; critical: string };
  "supervision.replied": { project: string; name: string };
  "budget.imported": { project: string; count: string };
};

class BadParams extends Error {}

function str(p: MessageParams, k: string): string {
  const v = p[k];
  if (typeof v !== "string") throw new BadParams(k);
  return v;
}

function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? "");
}

function build(key: string, p: MessageParams, lang: Lang): NotificationMessage | null {
  const d = dictionaries[lang];
  const m = d.notificationMessages;
  const actor = () => (typeof p.actor === "string" ? p.actor : d.common.unknownName);
  const kind = () => {
    const k = str(p, "kind");
    if (!Object.prototype.hasOwnProperty.call(m.kinds, k)) throw new BadParams("kind");
    return m.kinds[k as keyof typeof m.kinds];
  };
  const named = (title: string) => ({ title: fill(title, { name: str(p, "name") }), body: null });
  switch (key) {
    case "partida.completed": return named(m.partidaCompleted);
    case "partida.reopened": return named(m.partidaReopened);
    case "partida.created": return named(m.partidaCreated);
    case "block.closed": return named(m.blockClosed);
    case "block.reopened": return named(m.blockReopened);
    case "block.created": return named(m.blockCreated);
    case "reminder.resolved": return named(m.reminderResolved);
    case "request.created":
    case "alert.created":
      return { title: fill(m.requestCreated, { kind: kind(), code: str(p, "code"), title: str(p, "title") }), body: null };
    case "request.resolved":
    case "request.rejected":
      return {
        title: fill(key === "request.resolved" ? m.requestResolved : m.requestRejected, { kind: kind(), code: str(p, "code") }),
        body: fill(m.requestResolutionBody, { title: str(p, "title"), note: str(p, "note") }),
      };
    case "user.archived":
      return {
        title: fill(m.userArchived, { name: str(p, "name") }),
        body: fill(m.userArchivedBody, { name: str(p, "name"), role: roleLabel(str(p, "role"), lang), project: str(p, "project"), actor: str(p, "actor") }),
      };
    case "delete.partida": return { title: fill(m.partidaPurged, { name: str(p, "name") }), body: fill(m.partidaPurgedBody, { actor: actor() }) };
    case "delete.segment": return { title: fill(m.blockPurged, { name: str(p, "name") }), body: fill(m.blockPurgedBody, { actor: actor() }) };
    case "delete.project": return { title: fill(m.projectPurged, { name: str(p, "name") }), body: fill(m.projectPurgedBody, { actor: actor() }) };
    case "informe.ready": return { title: d.informes.notifyReady, body: str(p, "brief") };
    case "informe.failed": {
      const code = str(p, "error");
      const errors: Record<string, string> = d.serverErrors;
      if (!Object.prototype.hasOwnProperty.call(errors, code)) throw new BadParams("error");
      return { title: d.informes.notifyFailed, body: errors[code] };
    }
    case "supervision.created":
      return {
        title: fill(m.supervisionCreated, { project: str(p, "project") }),
        body: fill(m.supervisionCreatedBody, { critical: str(p, "critical") }),
      };
    case "supervision.replied":
      return {
        title: fill(m.supervisionReplied, { project: str(p, "project") }),
        body: fill(m.supervisionRepliedBody, { name: str(p, "name") }),
      };
    case "budget.imported":
      return {
        title: fill(m.budgetImported, { project: str(p, "project"), count: str(p, "count") }),
        body: null,
      };
    default: return null;
  }
}

/** Renders a message in `lang`; null when the key is unknown or the params are unusable. Never throws. */
export function renderNotificationMessage(key: string | null | undefined, params: unknown, lang: Lang): NotificationMessage | null {
  if (!key || !params || typeof params !== "object" || Array.isArray(params)) return null;
  try {
    return build(key, params as MessageParams, lang);
  } catch {
    return null;
  }
}

/** What a reader sees: the dictionary text when the row carries a usable key, else the stored text unchanged. */
export function localizeNotification<T extends { title: string; body: string | null; messageKey?: string | null; messageParams?: unknown }>(
  row: T,
  lang: Lang,
): { title: string; body: string | null } {
  const msg = renderNotificationMessage(row.messageKey, row.messageParams, lang);
  return msg ? { title: msg.title, body: msg.body } : { title: row.title, body: row.body };
}

/** Producer helper: Spanish title/body (stored, as before) plus key and raw params. */
export function messageFields<K extends MessageKey>(key: K, params: MessageParamsMap[K]) {
  const es = renderNotificationMessage(key, params, "es");
  if (!es) throw new Error(`Unrenderable notification message: ${key}`);
  return { title: es.title, body: es.body, messageKey: key, messageParams: params };
}

function stripPlaceholders(template: string): string {
  return template.replace(/\{\w+\}/g, " ");
}

const ENGLISH_TEMPLATE_TEXT: Record<MessageKey, string> = (() => {
  const d = dictionaries.en;
  const m = d.notificationMessages;
  const join = (...parts: string[]) => foldForSearch(parts.map(stripPlaceholders).join(" "));
  return {
    "partida.completed": join(m.partidaCompleted),
    "partida.reopened": join(m.partidaReopened),
    "partida.created": join(m.partidaCreated),
    "block.closed": join(m.blockClosed),
    "block.reopened": join(m.blockReopened),
    "block.created": join(m.blockCreated),
    "request.created": join(m.requestCreated, m.kinds.CHANGE),
    "alert.created": join(m.requestCreated, m.kinds.ALERT),
    "request.resolved": join(m.requestResolved, m.kinds.CHANGE, m.kinds.ALERT, m.requestResolutionBody),
    "request.rejected": join(m.requestRejected, m.kinds.CHANGE, m.kinds.ALERT, m.requestResolutionBody),
    "reminder.resolved": join(m.reminderResolved),
    "user.archived": join(m.userArchived, m.userArchivedBody),
    "delete.partida": join(m.partidaPurged, m.partidaPurgedBody),
    "delete.segment": join(m.blockPurged, m.blockPurgedBody),
    "delete.project": join(m.projectPurged, m.projectPurgedBody),
    "informe.ready": join(d.informes.notifyReady),
    "informe.failed": join(d.informes.notifyFailed),
    "supervision.created": join(m.supervisionCreated, m.supervisionCreatedBody),
    "supervision.replied": join(m.supervisionReplied, m.supervisionRepliedBody),
    "budget.imported": join(m.budgetImported),
  };
})();

/**
 * Returns the MessageKeys whose English template text matches `query` (after
 * search folding). Used by notification search when the viewer's language is
 * English so searching English template phrases matches rows whose stored
 * title/body columns are in Spanish.
 */
export function matchingEnglishMessageKeys(query: string): MessageKey[] {
  const folded = foldForSearch(query).trim();
  if (!folded) return [];
  return MESSAGE_KEYS.filter((key) => ENGLISH_TEMPLATE_TEXT[key].includes(folded));
}
