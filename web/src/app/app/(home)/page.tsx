import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getDict } from "@/i18n/server";
import { ActivityDashboard } from "@/components/activity-dashboard";
import { parseActivityKind, parseWindowDays } from "@/lib/activity/aggregate";
import { loadActivityDashboard } from "@/lib/activity/load";
import type { Role } from "@prisma/client";

type SearchParams = {
  view?: string;
  sort?: string;
  dir?: string;
  window?: string;
  projectId?: string;
  actorId?: string;
  kind?: string;
  status?: string;
  page?: string;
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
  const { lang, t } = await getDict();

  const windowDays = parseWindowDays(sp.window);
  const projectId = sp.projectId?.trim() || undefined;
  const actorId = sp.actorId?.trim() || undefined;
  const kind = parseActivityKind(sp.kind);
  const onlyUnread = sp.status === "unread";
  const parsedPage = parseInt(sp.page ?? "1", 10);
  const rawPage = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  const filters = { projectId, actorId, kind, onlyUnread };
  const data = await loadActivityDashboard(u, { windowDays, filters });

  return (
    <ActivityDashboard
      data={data}
      filters={filters}
      rawPage={rawPage}
      lang={lang}
      t={t}
    />
  );
}
