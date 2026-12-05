// Single shared source for informe archetype values and their names (R3 WS7).
// The names are the UI ones (i18n/dictionaries.ts archetypes.*), so the picker,
// the PDF header and the AI prompt agree in each language.
import { InformeArchetype } from "@prisma/client";
import { dictionaries, type Lang } from "@/i18n/dictionaries";

export const ARCHETYPE_VALUES: InformeArchetype[] = [
  InformeArchetype.OWNER,
  InformeArchetype.SENIOR_MANAGEMENT,
  InformeArchetype.PERSONAL_FEEDBACK,
];

const NAME_KEY = {
  OWNER: "owner",
  SENIOR_MANAGEMENT: "senior",
  PERSONAL_FEEDBACK: "personal",
} as const satisfies Record<InformeArchetype, string>;

export function archetypeName(archetype: InformeArchetype, lang: Lang): string {
  return dictionaries[lang].archetypes[NAME_KEY[archetype]];
}
