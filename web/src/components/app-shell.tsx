"use client";

import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Search, X } from "@/components/icons";
import { AppSidebar, type AppSidebarProps } from "@/components/app-sidebar";
import { CommandPalette, type CommandPaletteItem } from "@/components/ui/command-palette";
import { ToastProvider } from "@/components/ui/toast";
import { focusableIn } from "@/components/ui/focusable";

type AppShellProps = {
  initialCollapsed?: boolean;
  toastLabels?: { close: string; region: string };
  sidebarProps: Omit<AppSidebarProps, "collapsed" | "onToggleCollapse">;
  /** `dismiss` names the close button inside the drawer; it differs from the
   *  toggle's `close` so the two buttons never share an accessible name. */
  drawerLabels: { open: string; close: string; title: string; dismiss: string };
  quickJump: { label: string; placeholder: string; empty: string };
  commandItems: CommandPaletteItem[];
  offlineBar: ReactNode;
  children: ReactNode;
};

const RAIL_COOKIE = "r360_rail";

export function AppShell({
  initialCollapsed = false,
  toastLabels,
  sidebarProps,
  drawerLabels,
  quickJump,
  commandItems,
  offlineBar,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [shortcutLabel, setShortcutLabel] = useState("⌘K");

  const drawerRef = useRef<HTMLDivElement>(null);
  const toggleBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const isApple =
      typeof navigator !== "undefined" &&
      /(Mac|iPhone|iPad|iPod)/i.test(navigator.platform || navigator.userAgent);
    setShortcutLabel(isApple ? "⌘K" : "Ctrl K");
  }, []);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    const mq = window.matchMedia("(min-width: 1041px)");
    const onDesktop = (e: MediaQueryListEvent) => {
      if (e.matches) setDrawerOpen(false);
    };
    if (mq.matches) {
      setDrawerOpen(false);
      return;
    }
    mq.addEventListener("change", onDesktop);
    return () => mq.removeEventListener("change", onDesktop);
  }, [drawerOpen]);

  useEffect(() => {
    if (!drawerOpen) return;
    const panel = drawerRef.current;
    if (panel) focusableIn(panel)[0]?.focus();

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setDrawerOpen(false);
        toggleBtnRef.current?.focus();
        return;
      }
      if (e.key === "Tab" && drawerRef.current) {
        const nodes = focusableIn(drawerRef.current);
        if (nodes.length === 0) return;
        const firstEl = nodes[0];
        const lastEl = nodes[nodes.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === firstEl || !drawerRef.current.contains(document.activeElement)) {
            e.preventDefault();
            lastEl.focus();
          }
        } else if (document.activeElement === lastEl || !drawerRef.current.contains(document.activeElement)) {
          e.preventDefault();
          firstEl.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [drawerOpen]);

  function closeDrawer() {
    setDrawerOpen(false);
    toggleBtnRef.current?.focus();
  }

  // Following any link in the drawer closes it, the current page's link too
  // (no route change would close it then), and focus lands on the content.
  function onDrawerClick(event: MouseEvent<HTMLDivElement>) {
    // No defaultPrevented check: next/link prevents the default to route itself.
    if (event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!(event.target as HTMLElement).closest("a[href]")) return;
    setDrawerOpen(false);
    document.getElementById("app-content")?.focus({ preventScroll: true });
  }

  function toggleCollapse() {
    setCollapsed((prev) => {
      const next = !prev;
      document.cookie = `${RAIL_COOKIE}=${next ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`;
      return next;
    });
  }

  return (
    <ToastProvider closeLabel={toastLabels?.close} regionLabel={toastLabels?.region}>
      <div className={`app-frame${collapsed ? " is-collapsed" : ""}`}>
        {/* Desktop anchored rail */}
        <div className="app-rail">
          <AppSidebar
            {...sidebarProps}
            collapsed={collapsed}
            onToggleCollapse={toggleCollapse}
          />
        </div>

        {/* Mobile off-canvas drawer */}
        {drawerOpen && (
          <div
            className="drawer-overlay"
            onClick={closeDrawer}
            aria-hidden="true"
          />
        )}
        {/* The drawer copy of the sidebar mounts only while open, so the page
            never carries two live sidebars (duplicate links, pills and ids). */}
        <div
          ref={drawerRef}
          id="app-drawer"
          role="dialog"
          aria-modal="true"
          aria-label={drawerLabels.title}
          className={`drawer-panel${drawerOpen ? " is-open" : ""}`}
          inert={!drawerOpen || undefined}
          aria-hidden={!drawerOpen}
          onClick={onDrawerClick}
        >
          {drawerOpen && (
            <>
              <div className="drawer-head">
                <button type="button" className="btn btn-ghost btn-sm drawer-close" onClick={closeDrawer}>
                  <X size={14} />
                  <span>{drawerLabels.dismiss}</span>
                </button>
              </div>
              <AppSidebar {...sidebarProps} collapsed={false} />
            </>
          )}
        </div>

        {/* Main workspace column */}
        <div className="app-main-col">
          <header className="appbar appbar--app">
            <div className="app-topbar-inner">
              <div className="topbar-left">
                <button
                  ref={toggleBtnRef}
                  type="button"
                  className="drawer-toggle"
                  aria-expanded={drawerOpen}
                  aria-controls="app-drawer"
                  onClick={() => setDrawerOpen((v) => !v)}
                >
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                    {drawerOpen
                      ? <path d="M3 3l10 10M13 3L3 13" />
                      : <path d="M2 4h12M2 8h12M2 12h12" />}
                  </svg>
                  <span className="drawer-toggle-label">
                    {drawerOpen ? drawerLabels.close : drawerLabels.open}
                  </span>
                </button>
                <Link href="/app" className="brand topbar-mobile-brand">
                  <b>Raphel<span className="dot" aria-hidden="true">.</span></b>
                </Link>
              </div>
              <div className="topbar-right">
                <button
                  type="button"
                  className="cmdk-trigger"
                  onClick={() => setCmdOpen(true)}
                  aria-label={quickJump.label}
                >
                  <Search size={14} />
                  <span className="cmdk-trigger-label">{quickJump.label}</span>
                  <kbd className="cmdk-kbd">{shortcutLabel}</kbd>
                </button>
              </div>
            </div>
            {offlineBar}
          </header>

          <main id="app-content" tabIndex={-1} className="app-shell-main">
            {children}
          </main>
        </div>
      </div>

      <CommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        onToggle={() => setCmdOpen((v) => !v)}
        items={commandItems}
        placeholder={quickJump.placeholder}
        emptyLabel={quickJump.empty}
      />
    </ToastProvider>
  );
}
