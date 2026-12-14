// Home tab model. Each tab is a real route under /app, following the same
// contract as lib/project/tabs.ts using real route segments.

export const HOME_TABS = [
  { id: "activity", href: "/app" },
  { id: "sites", href: "/app/obras" },
] as const;

export type HomeTabId = (typeof HOME_TABS)[number]["id"];

export function activeHomeTab(pathname: string): HomeTabId {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (path === "/app/obras" || path.startsWith("/app/obras/")) return "sites";
  return "activity";
}
