import { rateLimit } from "@/lib/auth/rate-limit";
import { getDict } from "@/i18n/server";

/** PDF generation is CPU-heavy; every PDF route shares one per-user budget. */
export const PDF_MAX_PER_HOUR = 30;
const PDF_WINDOW_MS = 60 * 60 * 1000;

/**
 * Count one PDF request for `userId`. Returns a 429 response once the user
 * exceeds the hourly budget, or null when the request may proceed.
 */
export async function pdfRateLimitResponse(userId: string): Promise<Response | null> {
  if (!(await rateLimit(`pdf:user:${userId}`, PDF_MAX_PER_HOUR, PDF_WINDOW_MS))) return null;
  const { t } = await getDict();
  return new Response(t.serverErrors.tooManyAttempts, { status: 429 });
}
