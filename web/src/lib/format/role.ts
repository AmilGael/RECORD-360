import { dictionaries, type Lang } from "@/i18n/dictionaries";
import { formatRecordTime } from "@/lib/format/datetime";

/** The viewer's word for a stored role. An unknown value stays visible as stored. */
export function roleLabel(role: string, lang: Lang): string {
  const roles = dictionaries[lang].admin.roles;
  return Object.prototype.hasOwnProperty.call(roles, role) ? roles[role as keyof typeof roles] : role;
}

/** Who signed, in the viewer's language: name, role, and the Santo Domingo time. */
export function signatureCaption(signerName: string, signerRole: string, signedAt: Date, lang: Lang): string {
  return `${signerName} · ${roleLabel(signerRole, lang)} · ${formatRecordTime(signedAt, lang)}`;
}
