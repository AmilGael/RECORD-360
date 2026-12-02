import Link from "next/link";

/** Why the list is empty, what to do about it, and one way to do it. */
export function EmptyState({ title, hint, action }: { title: string; hint: string; action: { href: string; label: string } }) {
  return (
    <div className="empty-state">
      <p className="empty-state-title">{title}</p>
      <p className="empty-state-hint">{hint}</p>
      <Link href={action.href} className="btn btn-accent">{action.label}</Link>
    </div>
  );
}
