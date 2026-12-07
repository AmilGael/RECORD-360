import type { ReactNode } from "react";
import Link from "next/link";

type LinkAction = { href: string; label: string };

function isLinkAction(action: LinkAction | ReactNode): action is LinkAction {
  if (action == null || typeof action !== "object" || "$$typeof" in action) return false;
  return "href" in action && typeof action.href === "string" && "label" in action && typeof action.label === "string";
}

/** Structured empty state explaining why the view is empty, what to do, and one primary action. */
export function EmptyState({
  title,
  hint,
  action,
  icon,
}: {
  title: string;
  hint: string;
  action: LinkAction | ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="empty-state">
      {icon && <div className="empty-state-icon" aria-hidden="true">{icon}</div>}
      <p className="empty-state-title">{title}</p>
      <p className="empty-state-hint">{hint}</p>
      <div className="empty-state-action">
        {isLinkAction(action) ? <Link href={action.href} className="btn btn-accent">{action.label}</Link> : action}
      </div>
    </div>
  );
}
