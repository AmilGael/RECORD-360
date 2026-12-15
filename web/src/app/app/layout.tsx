import { Suspense } from "react";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { signOutAction } from "@/app/actions/session";
import { prisma } from "@/lib/db";
import { getDict } from "@/i18n/server";
import { requireFreshSession } from "@/lib/auth/session";
import { hasCompanyWideAccess, projectAccessWhere } from "@/lib/authz/projects";
import { roleLabel } from "@/lib/format/role";
import { OfflineProvider } from "@/components/offline-provider";
import { AppShell } from "@/components/app-shell";
import { NavTrail } from "@/components/nav-trail";
import { countPendingItems } from "@/lib/notifications/pending";
import { countActionUnread } from "@/lib/notifications/sections";
import type { CommandPaletteItem } from "@/components/ui/command-palette";
// The /app look, scoped under .raphel-app so landing and auth screens keep globals.css.
import "./raphel-app.css";

function roleAvatarClass(role: string): string {
  if (role === "ADMIN" || role === "SUPERADMIN") return "role-admin";
  if (role === "MANAGER") return "role-manager";
  if (role === "SUPERVISOR") return "role-supervisor";
  return "role-resident";
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireFreshSession().catch(() => redirect("/login"));
  const { id: userId, companyId, role, name } = user;
  const isAdmin = hasCompanyWideAccess(role);
  const isSuperAdmin = role === "SUPERADMIN";
  const { lang, t } = await getDict();
  const cookieStore = await cookies();
  const theme = cookieStore.get("r360_theme")?.value === "light" ? "light" : "dark";
  const initialCollapsed = cookieStore.get("r360_rail")?.value === "1";

  const [unread, pendingCount, recentSites] = await Promise.all([
    countActionUnread(userId),
    countPendingItems({ id: userId, companyId, role }),
    prisma.project.findMany({
      where: { ...projectAccessWhere({ id: userId, companyId, role }), archivedAt: null },
      select: { id: true, name: true },
      orderBy: { createdAt: "desc" },
      take: 6,
    }),
  ]);

  const commandItems: CommandPaletteItem[] = [
    { id: "nav-activity", group: t.sidebar.navigation, label: t.activity.tabActivity, href: "/app", icon: "site" },
    { id: "nav-sites", group: t.sidebar.navigation, label: t.nav.sites, href: "/app/obras", icon: "site" },
    { id: "nav-pending", group: t.sidebar.navigation, label: t.pendingWork.navLabel, meta: pendingCount > 0 ? String(pendingCount) : undefined, href: "/app/pending", icon: "pending" },
    { id: "nav-notifications", group: t.sidebar.navigation, label: t.nav.notifications, meta: unread > 0 ? String(unread) : undefined, href: "/app/notifications", icon: "notifications" },
    ...(isAdmin ? [{ id: "nav-team", group: t.sidebar.navigation, label: t.nav.team, href: "/app/admin", icon: "team" as const }] : []),
    { id: "nav-settings", group: t.sidebar.navigation, label: t.nav.settings, href: "/app/settings", icon: "settings" },
    ...recentSites.map((site) => ({
      id: `site-${site.id}`,
      group: t.nav.sites,
      label: site.name,
      href: `/app/projects/${site.id}`,
      icon: "site" as const,
    })),
  ];

  return (
    <div className="raphel-app grid-bg">
      <a href="#app-content" className="skip-link">{t.sidebar.skipToContent}</a>
      <Suspense fallback={null}>
        <NavTrail />
      </Suspense>
      <AppShell
        initialCollapsed={initialCollapsed}
        toastLabels={{ close: t.ui.dismiss, region: t.nav.notifications }}
        drawerLabels={{ open: t.sidebar.openMenu, close: t.sidebar.closeMenu, title: t.ui.navigationMenu, dismiss: t.sheet.close }}
        quickJump={{
          label: t.ui.quickJump,
          placeholder: t.ui.quickJumpPlaceholder,
          empty: t.ui.quickJumpEmpty,
        }}
        commandItems={commandItems}
        sidebarProps={{
          isAdmin,
          isSuperAdmin,
          unread,
          pendingCount,
          currentLang: lang,
          theme,
          user: {
            name: name || t.common.unknownName,
            roleLabel: roleLabel(role, lang),
            roleClass: roleAvatarClass(role),
          },
          userId,
          recentSites,
          labels: {
            nav: {
              activity: t.activity.tabActivity,
              sites: t.nav.sites,
              notifications: t.nav.notifications,
              team: t.nav.team,
              settings: t.nav.settings,
              pending: t.pendingWork.navLabel,
              accessRequests: t.operator.title,
            },
            navigation: t.sidebar.navigation,
            preferences: t.sidebar.preferences,
            signOut: t.sidebar.signOut,
            signOutPendingConfirm: t.sidebar.signOutPendingConfirm,
            theme: { light: t.sidebar.light, dark: t.sidebar.dark },
            language: t.ui.languageLabel,
            brandTagline: t.common.blackBox,
            collapseSidebar: t.ui.collapseSidebar,
            expandSidebar: t.ui.expandSidebar,
          },
          onSignOut: signOutAction,
        }}
        offlineBar={
          <OfflineProvider
            userId={userId}
            t={{
              queuedOne: t.offlineCapture.queuedOne,
              queuedMany: t.offlineCapture.queuedMany,
              syncNow: t.offlineCapture.syncNow,
              syncing: t.offlineCapture.syncing,
            }}
          />
        }
      >
        {children}
      </AppShell>
      {/* Portal target for the side sheet and overlays: inside .raphel-app so scoped tokens apply. */}
      <div id="sheet-root" />
    </div>
  );
}
