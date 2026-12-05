import { createHash } from "node:crypto";
import type { InformeArchetype } from "@prisma/client";
import type { Lang } from "@/i18n/dictionaries";

/**
 * Deterministic fingerprint of an informe request (M2).
 *
 * Two submissions of the same form by the same person produce the same key, so
 * the unique index on Informe.idempotencyKey points them at the current attempt.
 * A retry transfers the key to a new attempt and keeps the past result in history.
 * The server derives the key from validated inputs to prevent duplicate charges.
 *
 * requesterId is part of the key on purpose: two people legitimately asking for
 * the same report each get their own, because each is stamped with its own
 * requester and firma in the PDF.
 *
 * An identical request keeps its key over time. Changing the brief, scope,
 * archetype, period or report language produces a different key. Spanish keys
 * are as they were before reports had a language.
 */
const SEP = "\u0000";

export function buildInformeIdempotencyKey(input: {
  requesterId: string;
  projectId: string;
  scopeType: string;
  scopeId: string;
  archetype: InformeArchetype;
  brief: string;
  from: Date | null;
  to: Date | null;
  lang?: Lang;
}): string {
  // NUL separator: it cannot occur in a cuid, an enum value, an ISO date or a
  // Postgres text field, so no two distinct inputs can join to the same string.
  // A space would be ambiguous - the brief is free text and may contain them.
  // `brief` goes last so its content cannot bleed into a following field.
  const parts = [
    input.requesterId,
    input.projectId,
    input.scopeType,
    input.scopeId,
    input.archetype,
    input.from ? input.from.toISOString() : "",
    input.to ? input.to.toISOString() : "",
    input.brief,
  ];
  // Appended only for English: the brief cannot contain NUL, so no Spanish
  // request can join to the same string.
  if (input.lang === "en") parts.push("en");
  return createHash("sha256").update(parts.join(SEP)).digest("hex");
}
