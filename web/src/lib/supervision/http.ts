import { getDict } from "@/i18n/server";
import { toUserMessage, UserError } from "@/lib/errors/user-error";

const CODES: Record<string, string> = {
  supervisionSignatureMissing: "signature_missing",
  supervisionTooManyOpen: "too_many_open",
  supervisionTooManyStaged: "too_many_staged",
  supervisionPdfSibling: "pdf_sibling",
  supervisionPhotoInvalid: "photo_invalid",
  supervisionNotReady: "not_ready",
  unauthorized: "forbidden",
};

export function errorCodeFor(key: string): string {
  return CODES[key] ?? "invalid";
}

export function statusFor(key: string): number {
  if (key === "unauthorized") return 403;
  if (key === "supervisionTooManyOpen" || key === "supervisionTooManyStaged") return 429;
  if (key === "supervisionSignatureMissing") return 409;
  return 400;
}

export async function supervisionError(error: unknown, action: string): Promise<Response> {
  const { t } = await getDict();
  if (error instanceof UserError) {
    return Response.json(
      { error: toUserMessage(error, t, action), errorCode: errorCodeFor(error.key) },
      { status: statusFor(error.key) },
    );
  }
  const message = error instanceof Error ? error.message : "";
  if (message === "Unauthorized") return Response.json({ error: t.serverErrors.unauthorized, errorCode: "session_expired" }, { status: 401 });
  if (message === "Forbidden") return Response.json({ error: t.serverErrors.unauthorized, errorCode: "forbidden" }, { status: 403 });
  console.error(`[${action}]`, error);
  return Response.json({ error: t.serverErrors.generic, errorCode: "generic" }, { status: 500 });
}
