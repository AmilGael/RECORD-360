import type { EmailMessage } from "./types";

const APP_NAME = "Raphel";

/** Minimal HTML escaping for values interpolated into email bodies. */
function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Sent to a newly created/invited/approved user: a single-use link to set their password. */
export function accountActivationEmail(to: string, name: string, activationUrl: string): EmailMessage {
  return {
    to,
    subject: `${APP_NAME}: activa tu cuenta`,
    text:
      `Hola ${name},\n\n` +
      `Activa tu cuenta en ${APP_NAME} y define tu contraseña con este enlace ` +
      `(válido por 24 horas):\n\n${activationUrl}\n\n` +
      `Si no esperabas este correo, ignóralo.`,
    html:
      `<p>Hola ${esc(name)},</p>` +
      `<p>Activa tu cuenta en <b>${APP_NAME}</b> y define tu contraseña con este enlace ` +
      `(válido por 24 horas):</p>` +
      `<p><a href="${esc(activationUrl)}">Activar mi cuenta</a></p>` +
      `<p>Si no esperabas este correo, ignóralo.</p>`,
  };
}

export type AccessRequestSummary = {
  businessName: string;
  contactName: string;
  email: string;
  phone: string;
  website?: string | null;
  message?: string | null;
};

/** Sent to operators when a new access request arrives. */
export function newAccessRequestEmail(to: string, req: AccessRequestSummary, reviewUrl?: string): EmailMessage {
  const rows =
    `Empresa: ${req.businessName}\n` +
    `Contacto: ${req.contactName}\n` +
    `Correo: ${req.email}\n` +
    `Teléfono: ${req.phone}\n` +
    (req.website ? `Sitio: ${req.website}\n` : "") +
    (req.message ? `Mensaje: ${req.message}\n` : "");
  const htmlRows =
    `<li>Empresa: <b>${esc(req.businessName)}</b></li>` +
    `<li>Contacto: ${esc(req.contactName)}</li>` +
    `<li>Correo: ${esc(req.email)}</li>` +
    `<li>Teléfono: ${esc(req.phone)}</li>` +
    (req.website ? `<li>Sitio: ${esc(req.website)}</li>` : "") +
    (req.message ? `<li>Mensaje: ${esc(req.message)}</li>` : "");
  const link = reviewUrl ? `\n\nRevisar: ${reviewUrl}` : "";
  const htmlLink = reviewUrl ? `<p><a href="${esc(reviewUrl)}">Revisar solicitudes</a></p>` : "";
  return {
    to,
    subject: `${APP_NAME}: nueva solicitud de acceso`,
    text: `Nueva solicitud de acceso en ${APP_NAME}.\n\n${rows}${link}`,
    html: `<p>Nueva solicitud de acceso en <b>${APP_NAME}</b>.</p><ul>${htmlRows}</ul>${htmlLink}`,
  };
}

/** Sent when a user (or their admin) requests a password reset: a single-use link, never a credential. */
export function passwordResetLinkEmail(to: string, name: string, resetUrl: string): EmailMessage {
  return {
    to,
    subject: `${APP_NAME}: restablece tu contraseña`,
    text:
      `Hola ${name},\n\n` +
      `Restablece tu contraseña de ${APP_NAME} con este enlace (válido por 2 horas):\n\n` +
      `${resetUrl}\n\n` +
      `Si no solicitaste este cambio, ignora este correo. Tu contraseña actual sigue vigente.`,
    html:
      `<p>Hola ${esc(name)},</p>` +
      `<p>Restablece tu contraseña de <b>${APP_NAME}</b> con este enlace (válido por 2 horas):</p>` +
      `<p><a href="${esc(resetUrl)}">Restablecer contraseña</a></p>` +
      `<p>Si no solicitaste este cambio, ignora este correo. Tu contraseña actual sigue vigente.</p>`,
  };
}

/**
 * Sent to the OLD address when a member's email moves, so a takeover can't go
 * unnoticed. `sessionsRevoked` is false when an admin changed their own address.
 */
export function emailChangedNoticeEmail(
  to: string,
  name: string,
  newEmail: string,
  { sessionsRevoked }: { sessionsRevoked: boolean },
): EmailMessage {
  const who = sessionsRevoked ? "Un administrador de tu empresa cambió" : "Se cambió";
  const closed = sessionsRevoked ? " Se cerraron tus sesiones abiertas." : "";
  return {
    to,
    subject: `${APP_NAME}: cambiaron el correo de tu cuenta`,
    text:
      `Hola ${name},\n\n` +
      `${who} el correo de tu cuenta de ${APP_NAME} a ${newEmail}.${closed}\n\n` +
      `Si no esperabas este cambio, contacta a tu empresa de inmediato.`,
    html:
      `<p>Hola ${esc(name)},</p>` +
      `<p>${who} el correo de tu cuenta de <b>${APP_NAME}</b> a ${esc(newEmail)}.${closed}</p>` +
      `<p>Si no esperabas este cambio, contacta a tu empresa de inmediato.</p>`,
  };
}
