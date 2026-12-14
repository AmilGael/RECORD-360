"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SlideRow } from "@/components/slide-row";
import { Activity, Folder } from "@/components/icons";
import { HOME_TABS, activeHomeTab, type HomeTabId } from "@/lib/home/tabs";

/**
 * Primary home tab strip: "Actividad" (/app) and "Obras" (/app/obras).
 * Follows the ProjectTabs + SlideRow pattern using real route segments.
 */
export function HomeTabs({
  labels,
  ariaLabel,
  unreadCount,
  sitesCount,
}: {
  labels: Record<HomeTabId, string>;
  ariaLabel: string;
  unreadCount?: number;
  sitesCount?: number;
}) {
  const pathname = usePathname();
  const active = activeHomeTab(pathname);

  return (
    <nav aria-label={ariaLabel} className="home-tabs-nav">
      <SlideRow className="tabs project-tabs home-tabs" activeKey={pathname}>
        {HOME_TABS.map((tab) => {
          const on = tab.id === active;
          const Icon = tab.id === "activity" ? Activity : Folder;
          const badge =
            tab.id === "activity"
              ? unreadCount && unreadCount > 0
                ? unreadCount
                : null
              : typeof sitesCount === "number"
                ? sitesCount
                : null;
          return (
            <Link
              key={tab.id}
              href={tab.href}
              className={`tab${on ? " is-on" : ""}`}
              aria-current={on ? "page" : undefined}
            >
              <Icon size={14} />
              <span>{labels[tab.id]}</span>
              {badge !== null && (
                <span
                  className={`home-tab-pill${tab.id === "activity" ? " is-accent" : ""}`}
                >
                  {badge}
                </span>
              )}
            </Link>
          );
        })}
      </SlideRow>
    </nav>
  );
}
