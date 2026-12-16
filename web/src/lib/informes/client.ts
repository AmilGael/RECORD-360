import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { UserError } from "@/lib/errors/user-error";

// Decision D2, revised 2026-12-07: Sonnet 5.5 replaces Sonnet 4.6 (owner's
// call). The request is bounded below Netlify's current 60-second synchronous
// ceiling and retries at most once so SDK retries cannot silently multiply the
// user-visible wait.
export const INFORME_MODEL = "claude-sonnet-5-5";
// The prompt contract caps output at 900 words. Sonnet 5.5's tokenizer uses
// ~30% more tokens than Sonnet 4.6 for the same text; 4096 gives comfortable
// headroom so legitimate reports do not hit the max_tokens guard below.
export const INFORME_MAX_TOKENS = 4096;
export const INFORME_TIMEOUT_MS = 50_000;
export const INFORME_MAX_RETRIES = 1;

/**
 * An Anthropic account with no remaining credit rejects every request with a
 * 400 invalid_request_error whose message names the credit balance — NOT a 401
 * and not a 429, so it lands in neither the auth nor the busy/retry branch.
 * Without this it degrades to the generic "try again" message, which is advice
 * that cannot succeed until the account is topped up. Verified live against the
 * real API: `400 {"type":"invalid_request_error","message":"Your credit balance
 * is too low to access the Anthropic API. Please go to Plans & Billing…"}`.
 */
export function isCreditExhaustedError(e: unknown): boolean {
  if (!(e instanceof Anthropic.APIError) || Number(e.status) !== 400) return false;
  return /credit balance is too low|plans\s*&\s*billing/i.test(String(e.message ?? ""));
}

export async function generateInformeContent(system: string, userMessage: string): Promise<string> {
  const client = new Anthropic({
    timeout: INFORME_TIMEOUT_MS,
    maxRetries: INFORME_MAX_RETRIES,
  }); // reads ANTHROPIC_API_KEY
  const res = await client.messages.create(
    {
      model: INFORME_MODEL,
      max_tokens: INFORME_MAX_TOKENS,
      // Sonnet 5.5 rejects `thinking: {type: "disabled"}` with a 400.
      // `between_tools` is its thinking-off setting (Sonnet 5.5 only, effort
      // high or below, no other field). SDK 0.104 predates it, hence the cast.
      thinking: { type: "between_tools" } as unknown as Anthropic.ThinkingConfigParam,
      output_config: { effort: "low" },
      system,
      messages: [{ role: "user", content: userMessage }],
    },
    // Cap the total wait across the initial call and any SDK retry so a retry
    // cannot push the request past Netlify's 60-second ceiling.
    { signal: AbortSignal.timeout(INFORME_TIMEOUT_MS) },
  );
  // A cut-off response must not be stored as READY.
  if (res.stop_reason === "max_tokens") throw new UserError("informeFailed");
  // A safety decline is an HTTP 200 with stop_reason "refusal"; any partial
  // text in it is not a report.
  if (res.stop_reason === "refusal") throw new UserError("informeEmpty");
  const text = res.content.find((b) => b.type === "text");
  if (!text || text.type !== "text" || !text.text.trim()) throw new UserError("informeEmpty");
  return text.text;
}
