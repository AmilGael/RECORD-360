// R3 WS3: server-side (DB-level) search/filter for the notifications page.
// Never fetch-all-then-filter: every clause narrows the SQL query, and
// getNotificationSections pages on top of it. Text is folded the same way as
// obra search.
import { Prisma, type NotificationSeverity } from "@prisma/client";
import type { Lang } from "@/i18n/dictionaries";
import { foldedLike } from "@/lib/text/sql-fold";
import { LEGACY_TYPE_ALIASES, type EventKey } from "./events";
import { matchingEnglishMessageKeys } from "./messages";
import { searchLikePattern } from "@/lib/text/fold";
import { laneSql, type Lane } from "@/lib/work/action-rules";

export type NotificationFilters = {
  q?: string;
  status?: "unread" | "read" | "done";
  lane?: Lane;
  projectId?: string;
  type?: EventKey;
  severity?: NotificationSeverity;
  from?: Date;
  to?: Date;
};

// Legacy `type` strings (e.g. "cambio.created") that alias a given canonical
// key — so filtering by `request.created` also matches pre-WS3 rows that only
// ever wrote the legacy string and never got an eventKey backfilled.
export function legacyAliasesFor(key: EventKey): string[] {
  return Object.entries(LEGACY_TYPE_ALIASES)
    .filter(([, canonical]) => canonical === key)
    .map(([legacy]) => legacy);
}

/** An instant as a UTC timestamp-without-tz value. A bare Date parameter would be
 *  shifted by the session TimeZone (see the same cast in lib/analytics/project.ts). */
function utcTimestampSql(instant: Date): Prisma.Sql {
  return Prisma.sql`(${instant.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;
}

/**
 * The one WHERE for the notifications page: counting and paging run on it
 * directly, so a broad text query ("a") never ships its matching ids back to
 * the database as an IN list. `status` unread and read leave out rows marked
 * Hecho; `done` selects only those.
 */
export function notificationWhereSql(userId: string, f: NotificationFilters, lang: Lang = "es"): Prisma.Sql {
  const parts: Prisma.Sql[] = [Prisma.sql`"userId" = ${userId}`];
  if (f.status === "unread") parts.push(Prisma.sql`"readAt" IS NULL AND "doneAt" IS NULL`);
  if (f.status === "read") parts.push(Prisma.sql`"readAt" IS NOT NULL AND "doneAt" IS NULL`);
  if (f.status === "done") parts.push(Prisma.sql`"doneAt" IS NOT NULL`);
  if (f.lane) parts.push(laneSql(f.lane));
  if (f.projectId) parts.push(Prisma.sql`"projectId" = ${f.projectId}`);
  if (f.type) {
    if (f.type === "partida.deleted") {
      parts.push(
        Prisma.sql`("eventKey" = 'partida.deleted' OR ("eventKey" IS NULL AND "type" = 'delete.permanent' AND "messageKey" = 'delete.partida'))`,
      );
    } else {
      const legacy = legacyAliasesFor(f.type);
      parts.push(legacy.length
        ? Prisma.sql`("eventKey" = ${f.type} OR "type" IN (${Prisma.join(legacy)}))`
        : Prisma.sql`"eventKey" = ${f.type}`);
    }
  }
  if (f.severity) parts.push(Prisma.sql`"severity" = CAST(${f.severity} AS "NotificationSeverity")`);
  if (f.from) parts.push(Prisma.sql`"createdAt" >= ${utcTimestampSql(f.from)}`);
  if (f.to) parts.push(Prisma.sql`"createdAt" <= ${utcTimestampSql(f.to)}`);
  const pattern = f.q ? searchLikePattern(f.q) : null;
  if (pattern) {
    const enKeys = lang === "en" ? matchingEnglishMessageKeys(f.q!) : [];
    const textMatch = Prisma.sql`${foldedLike(Prisma.raw(`title`), pattern)} OR ${foldedLike(Prisma.raw(`body`), pattern)}`;
    parts.push(
      enKeys.length > 0
        ? Prisma.sql`(${textMatch} OR "messageKey" IN (${Prisma.join(enKeys)}))`
        : Prisma.sql`(${textMatch})`,
    );
  }
  return Prisma.join(parts, " AND ");
}
