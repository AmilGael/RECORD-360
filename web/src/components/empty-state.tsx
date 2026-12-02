import type { ReactNode } from "react";
import Link from "next/link";

type LinkAction = { href: string; label: string };

function isLinkAction(action: LinkAction | ReactNode): action is LinkAction {
  if (action == null || typeof action !== "object" || "$$typeof" in action) return false;
  return "href" in action && typeof action.href === "string" && "label" in action && typeof action.label === "string";
}

/** Why the list is empty, what to do about it, and one way to do it. */
export function EmptyState({ title, hint, action }: { title: string; hint: string; action: LinkAction | ReactNode }) {
  return (
    <div className="empty-state">
      <p className="empty-state-title">{title}</p>
      <p className="empty-state-hint">{hint}</p>
      {isLinkAction(action) ? <Link href={action.href} className="btn btn-accent">{action.label}</Link> : action}
    </div>
  );
}
