import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { signOut } from "@/auth";
import { getDict } from "@/i18n/server";
import { requireFreshSession } from "@/lib/auth/session";
import { OfflineProvider } from "@/components/offline-provider";
import { AppSidebar } from "@/components/app-sidebar";
import { SidebarDrawer } from "@/components/sidebar-drawer";
import { NavTrail } from "@/components/nav-trail";
import { countPendingItems } from "@/lib/notifications/pending";
import { countActionUnread } from "@/lib/notifications/sections";
import { cookies } from "next/headers";
// The /app look, scoped under .raphel-app so landing and auth screens keep globals.css.
import "./raphel-app.css";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // DB-backed session freshness/revocation runs here (Node runtime — Prisma can't
  // run in edge middleware). This gates every /app navigation: a disabled user, or
  // one whose tenant/role changed, is redirected to /login on their next move.
  const user = await requireFreshSession().catch(() => redirect("/login"));
  const { id: userId, companyId, role } = user;
  const isAdmin = role === "ADMIN" || role === "MANAGER";
  const { lang, t } = await getDict();
  // Night is the world's native state (direction contract + confirmed
  // dark-first): first run lands on night shift; day is the chosen derivation.
  const theme = (await cookies()).get("r360_theme")?.value === "light" ? "light" : "dark";

  const [unread, pendingCount] = await Promise.all([
    // Only "Requiere acción": completions and uploads must not drive the badge.
    countActionUnread(userId),
    // R3 WS1: sidebar badge for the operational pending queue (/app/pending) —
    // same scope rules (projectAccessWhere) as the queue itself.
    countPendingItems({ id: userId, companyId, role }),
  ]);

  async function signOutAction() {
    "use server";
    await signOut({ redirectTo: "/login" });
  }

  return (
    <div className="raphel-app grid-bg" style={{ minHeight: "100vh" }}>
      <a href="#app-content" className="skip-link">{t.sidebar.skipToContent}</a>
      <Suspense fallback={null}>
        <NavTrail />
      </Suspense>
      <header className="appbar appbar--app">
        <div className="appbar-inner">
          <Link href="/app" className="brand"><b>Raphel<span className="dot" aria-hidden="true">.</span></b><span className="tag">{t.common.blackBox}</span></Link>
        </div>
        <OfflineProvider t={{
          queuedOne: t.offlineCapture.queuedOne, queuedMany: t.offlineCapture.queuedMany,
          syncNow: t.offlineCapture.syncNow, syncing: t.offlineCapture.syncing,
        }} />
      </header>
      <div className="app-shell">
        <SidebarDrawer labels={{ open: t.sidebar.openMenu, close: t.sidebar.closeMenu }}>
          <AppSidebar
            isAdmin={isAdmin}
            unread={unread}
            pendingCount={pendingCount}
            currentLang={lang}
            theme={theme}
            labels={{
              nav: { sites: t.nav.sites, notifications: t.nav.notifications, team: t.nav.team, pending: t.pendingWork.navLabel },
              navigation: t.sidebar.navigation,
              preferences: t.sidebar.preferences,
              signOut: t.sidebar.signOut,
              theme: { light: t.sidebar.light, dark: t.sidebar.dark },
              brandTagline: t.common.blackBox,
            }}
            onSignOut={signOutAction}
          />
        </SidebarDrawer>
        <main id="app-content" tabIndex={-1} className="app-shell-main">{children}</main>
      </div>
      {/* Portal target for the side sheet (Task 4): inside the wrapper so it gets the scoped tokens. */}
      <div id="sheet-root" />
    </div>
  );
}
