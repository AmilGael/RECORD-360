/** Shared cap for obra search queries across the page, client box, API route, and search helper. */
export const PROJECT_SEARCH_MAX_QUERY = 200;

export function normalizeProjectSearchQuery(raw: string | null | undefined): string {
  return (raw ?? "").trim().slice(0, PROJECT_SEARCH_MAX_QUERY);
}
