import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getDict } from "@/i18n/server";
import { ActivityDashboard, type ActivityTreeViewMode } from "@/components/activity-dashboard";
import {
  parseActivityKind,
  parseSheetKind,
  parseTimelineLimit,
  parseWindowDays,
  resolveInitialSheet,
} from "@/lib/activity/aggregate";
import { loadActivityDashboard } from "@/lib/activity/load";
import type { Role } from "@prisma/client";

type SearchParams = {
  view?: string;
  sort?: string;
  dir?: string;
  window?: string;
  node?: string;
  sheet?: string;
  projectId?: string;
  actorId?: string;
  kind?: string;
  status?: string;
  limit?: string;
};

export default async function ActivityHomePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const sp = await searchParams;

  // Preserve legacy table bookmarks (/app?view=activas or ?view=archivadas)
  // by forwarding them cleanly to the Obras tab route.
  if (sp.view === "activas" || sp.view === "archivadas") {
    const qs = new URLSearchParams();
    qs.set("view", sp.view);
    if (sp.sort) qs.set("sort", sp.sort);
    if (sp.dir) qs.set("dir", sp.dir);
    redirect(`/app/obras?${qs.toString()}`);
  }

  const session = await auth();
  const u = session!.user as { id: string; companyId: string; role: Role };
  const [{ lang, t }, cookieStore] = await Promise.all([getDict(), cookies()]);
  const rawView = cookieStore.get("r360_activity_view")?.value;
  const initialViewMode: ActivityTreeViewMode | undefined =
    rawView === "tree" || rawView === "folders" ? rawView : undefined;

  const windowDays = parseWindowDays(sp.window);
  const rawNodeId = sp.node?.trim() || undefined;
  const legacyProjectId = sp.projectId?.trim() || undefined;
  const nodeId = rawNodeId ?? (legacyProjectId ? `p:${legacyProjectId}` : undefined);
  const rawSheet = parseSheetKind(sp.sheet);
  const actorId = sp.actorId?.trim() || undefined;
  const kind = parseActivityKind(sp.kind);
  const onlyUnread = sp.status === "unread";
  const timelineLimit = parseTimelineLimit(sp.limit);

  const filters = { nodeId, actorId, kind, onlyUnread };
  const data = await loadActivityDashboard(u, { windowDays, filters });
  const initialSheet = resolveInitialSheet(rawSheet, data);

  return (
    <ActivityDashboard
      data={data}
      filters={filters}
      initialSheet={initialSheet}
      initialViewMode={initialViewMode}
      timelineLimit={timelineLimit}
      lang={lang}
      t={t}
    />
  );
}
