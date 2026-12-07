"use client";

import { useOptimistic, useState, type ReactNode } from "react";
import Link from "next/link";
import { resolveReminder } from "@/app/actions/reminders";
import { Check } from "@/components/icons";
import { SubmitButton } from "@/components/submit-button";
import { useToast } from "@/components/ui/toast";

export type PendingRow = {
  id: string;
  content: ReactNode;
  action:
    | { kind: "resolve"; registroId: string }
    | { kind: "link"; href: string; label: string; primary?: boolean };
};

/**
 * The pending queue. Resolve hides its row at once (optimistic, urgent
 * priority) while the server action and the revalidated tree arrive in the
 * transition; if the action fails, the optimistic removal reverts and surfaces
 * both an inline alert and an error toast.
 */
export function PendingList({
  rows,
  empty,
  labels,
}: {
  rows: PendingRow[];
  /** Shown when nothing is left, including after the last row is resolved. */
  empty: ReactNode;
  labels: { resolve: string; resolveError: string; resolvedToast?: string };
}) {
  const [visible, hideRow] = useOptimistic(rows, (current, id: string) =>
    current.filter((r) => r.id !== id),
  );
  const [failedId, setFailedId] = useState<string | null>(null);
  const { toast } = useToast();

  async function resolve(id: string, formData: FormData) {
    setFailedId(null);
    hideRow(id);
    try {
      await resolveReminder(formData);
      if (labels.resolvedToast) {
        toast({ message: labels.resolvedToast, variant: "success" });
      }
    } catch {
      setFailedId(id);
      toast({ message: labels.resolveError, variant: "error" });
    }
  }

  if (visible.length === 0) return empty;

  return (
    <div className="inbox-list">
      {visible.map((row) => (
        <div key={row.id} className="inbox-row">
          <div className="inbox-row-main">
            {row.content}
            {failedId === row.id && (
              <p role="alert" className="form-error mt-1.5 mb-0">
                {labels.resolveError}
              </p>
            )}
          </div>
          <div className="inbox-row-actions">
            {row.action.kind === "resolve" ? (
              <form action={resolve.bind(null, row.id)}>
                <input type="hidden" name="registroId" value={row.action.registroId} />
                <SubmitButton className="btn btn-accent btn-sm whitespace-nowrap">
                  <Check size={13} />
                  <span>{labels.resolve}</span>
                </SubmitButton>
              </form>
            ) : (
              <Link
                href={row.action.href}
                className={
                  row.action.primary
                    ? "btn btn-accent btn-sm whitespace-nowrap"
                    : "btn btn-ghost btn-sm whitespace-nowrap"
                }
              >
                {row.action.label}
              </Link>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
