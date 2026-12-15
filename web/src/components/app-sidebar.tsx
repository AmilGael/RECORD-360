"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, AlertCircle, Bell, Folder, LogOut, PanelLeft, Settings, ShieldCheck, Users } from "@/components/icons";
import { LanguageSwitcher } from "@/components/language-switcher";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { SignOutForm } from "@/components/sign-out-form";

export type AppSidebarProps = {
  isAdmin: boolean;
  isSuperAdmin?: boolean;
  unread: number;
  pendingCount: number;
  currentLang: "es" | "en";
  theme: "light" | "dark";
  user?: { name: string; roleLabel: string; roleClass: string };
  /** Signed-in user id: scopes the unsynced-registros check on sign-out. */
  userId: string;
  recentSites?: { id: string; name: string }[];
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  labels: {
    nav: { activity: string; sites: string; notifications: string; team: string; settings: string; pending: string; accessRequests?: string };
    navigation: string;
    preferences: string;
    signOut: string;
    signOutPendingConfirm: string;
    theme: { light: string; dark: string };
    language?: string;
    brandTagline: string;
    collapseSidebar?: string;
    expandSidebar?: string;
  };
  onSignOut: () => Promise<void>;
};

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "R";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function AppSidebar({
  isAdmin,
  isSuperAdmin = false,
  unread,
  pendingCount,
  currentLang,
  theme,
  user,
  userId,
  recentSites = [],
  collapsed = false,
  onToggleCollapse,
  labels,
  onSignOut,
}: AppSidebarProps) {
  const pathname = usePathname();
  const isOn = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const activityActive = pathname === "/app";
  const sitesActive =
    pathname === "/app/obras" ||
    pathname.startsWith("/app/projects/") ||
    pathname.startsWith("/app/partidas/");

  return (
    <aside className="app-sidebar">
      <div className="rail-masthead">
        <Link href="/app" className="brand rail-hide-collapsed">
          <b>Raphel<span className="dot" aria-hidden="true">.</span></b>
          <span className="tag">{labels.brandTagline}</span>
        </Link>
        {onToggleCollapse && (
          <button
            type="button"
            className="rail-collapse-btn"
            onClick={onToggleCollapse}
            aria-label={collapsed ? (labels.expandSidebar ?? "Expand sidebar") : (labels.collapseSidebar ?? "Collapse sidebar")}
            title={collapsed ? (labels.expandSidebar ?? "Expand sidebar") : (labels.collapseSidebar ?? "Collapse sidebar")}
            aria-pressed={collapsed}
          >
            <PanelLeft size={16} />
          </button>
        )}
      </div>

      <section className="sidebar-section">
        <div className="sidebar-heading">{labels.navigation}</div>
        <nav className="sidebar-nav" aria-label={labels.navigation}>
          <Link
            href="/app"
            className={`sidebar-link${activityActive ? " is-on" : ""}`}
            title={collapsed ? labels.nav.activity : undefined}
            aria-label={collapsed ? labels.nav.activity : undefined}
            aria-current={activityActive ? "page" : undefined}
          >
            <Activity size={16} />
            <span className="rail-hide-collapsed">{labels.nav.activity}</span>
          </Link>
          <Link
            href="/app/obras"
            className={`sidebar-link${sitesActive ? " is-on" : ""}`}
            title={collapsed ? labels.nav.sites : undefined}
            aria-label={collapsed ? labels.nav.sites : undefined}
            aria-current={pathname === "/app/obras" ? "page" : undefined}
          >
            <Folder size={16} />
            <span className="rail-hide-collapsed">{labels.nav.sites}</span>
          </Link>
          <Link
            href="/app/pending"
            className={`sidebar-link${isOn("/app/pending") ? " is-on" : ""}`}
            title={collapsed ? labels.nav.pending : undefined}
            aria-label={collapsed ? `${labels.nav.pending}${pendingCount > 0 ? ` (${pendingCount})` : ""}` : undefined}
            aria-current={isOn("/app/pending") ? "page" : undefined}
          >
            <AlertCircle size={16} />
            <span className="rail-hide-collapsed">{labels.nav.pending}</span>
            {pendingCount > 0 && <span className="sidebar-pill rail-hide-collapsed">{pendingCount}</span>}
          </Link>
          <Link
            href="/app/notifications"
            className={`sidebar-link${isOn("/app/notifications") ? " is-on" : ""}`}
            title={collapsed ? labels.nav.notifications : undefined}
            aria-label={collapsed ? `${labels.nav.notifications}${unread > 0 ? ` (${unread})` : ""}` : undefined}
            aria-current={isOn("/app/notifications") ? "page" : undefined}
          >
            <Bell size={16} />
            <span className="rail-hide-collapsed">{labels.nav.notifications}</span>
            {unread > 0 && <span className="sidebar-pill rail-hide-collapsed">{unread}</span>}
          </Link>
          {isAdmin && (
            <Link
              href="/app/admin"
              className={`sidebar-link${isOn("/app/admin") ? " is-on" : ""}`}
              title={collapsed ? labels.nav.team : undefined}
              aria-label={collapsed ? labels.nav.team : undefined}
              aria-current={isOn("/app/admin") ? "page" : undefined}
            >
              <Users size={16} />
              <span className="rail-hide-collapsed">{labels.nav.team}</span>
            </Link>
          )}
          {isSuperAdmin && labels.nav.accessRequests && (
            <Link
              href="/app/operator/access-requests"
              className={`sidebar-link${isOn("/app/operator/access-requests") ? " is-on" : ""}`}
              title={collapsed ? labels.nav.accessRequests : undefined}
              aria-label={collapsed ? labels.nav.accessRequests : undefined}
              aria-current={isOn("/app/operator/access-requests") ? "page" : undefined}
            >
              <ShieldCheck size={16} />
              <span className="rail-hide-collapsed">{labels.nav.accessRequests}</span>
            </Link>
          )}
          <Link
            href="/app/settings"
            className={`sidebar-link${isOn("/app/settings") ? " is-on" : ""}`}
            title={collapsed ? labels.nav.settings : undefined}
            aria-label={collapsed ? labels.nav.settings : undefined}
            aria-current={isOn("/app/settings") ? "page" : undefined}
          >
            <Settings size={16} />
            <span className="rail-hide-collapsed">{labels.nav.settings}</span>
          </Link>
        </nav>
      </section>

      {recentSites.length > 0 && (
        <section className="sidebar-section rail-hide-collapsed">
          <div className="sidebar-heading">{labels.nav.sites}</div>
          <nav className="sidebar-nav" aria-label={labels.nav.sites}>
            {recentSites.map((site) => (
              <Link
                key={site.id}
                href={`/app/projects/${site.id}`}
                className={`rail-recent-link${pathname.startsWith(`/app/projects/${site.id}`) ? " is-on" : ""}`}
                title={site.name}
              >
                <span className="rail-recent-dot" aria-hidden="true" />
                <span className="rail-recent-name">{site.name}</span>
              </Link>
            ))}
          </nav>
        </section>
      )}

      <div className="rail-footer">
        {user && (
          <Link href="/app/settings" className="rail-user rail-hide-collapsed" title={labels.nav.settings}>
            <span className={`avatar is-sm ${user.roleClass}`} aria-hidden="true">
              {initialsOf(user.name)}
            </span>
            <div className="rail-user-meta">
              <span className="rail-user-name">{user.name}</span>
              <span className="rail-user-role">{user.roleLabel}</span>
            </div>
          </Link>
        )}
        <div className="rail-prefs-row rail-hide-collapsed">
          <ThemeSwitcher initialTheme={theme} labels={labels.theme} />
          <LanguageSwitcher current={currentLang} label={labels.language} />
        </div>
        <SignOutForm action={onSignOut} userId={userId} pendingConfirm={labels.signOutPendingConfirm}>
          <button
            type="submit"
            className="sidebar-signout"
            title={collapsed ? labels.signOut : undefined}
            aria-label={collapsed ? labels.signOut : undefined}
          >
            <LogOut size={15} />
            <span className="rail-hide-collapsed">{labels.signOut}</span>
          </button>
        </SignOutForm>
      </div>
    </aside>
  );
}
