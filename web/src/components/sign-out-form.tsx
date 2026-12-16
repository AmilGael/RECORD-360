"use client";

import { useRef, type FormEvent, type ReactNode } from "react";
import { IndexedDbQueue, unsyncedCountForUser } from "@/lib/offline/queue";
import { SupervisionDraftStore, unsyncedSupervisionCountForUser } from "@/lib/offline/supervision-queue";

// One connection per page, like the composer and pending list.
let queue: IndexedDbQueue | null = null;
function getQueue() {
  return (queue ??= new IndexedDbQueue());
}

let supervisions: SupervisionDraftStore | null = null;
function getSupervisions() {
  return (supervisions ??= new SupervisionDraftStore());
}

/**
 * Sign-out form that first checks this device's offline queue: when the user
 * still has registros waiting on the server, it asks before leaving (they stay
 * on the device, scoped to this user, and sync on the next sign-in).
 */
export function SignOutForm({
  action,
  userId,
  pendingConfirm,
  className,
  children,
}: {
  action: () => Promise<void>;
  userId: string;
  /** Confirm text; `{count}` is replaced with the number of unsynced items. */
  pendingConfirm: string;
  className?: string;
  children: ReactNode;
}) {
  const confirmed = useRef(false);
  const checking = useRef(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    if (confirmed.current) {
      confirmed.current = false;
      return;
    }
    e.preventDefault();
    if (checking.current) return; // a double click while the queue is read
    checking.current = true;
    const form = e.currentTarget;
    try {
      let count = 0;
      try {
        const [registros, drafts] = await Promise.all([
          unsyncedCountForUser(getQueue(), userId),
          unsyncedSupervisionCountForUser(getSupervisions(), userId),
        ]);
        count = registros + drafts;
      } catch {
        count = 0; // no IndexedDB (private mode): nothing can be queued
      }
      if (count > 0 && !window.confirm(pendingConfirm.replace("{count}", String(count)))) return;
      confirmed.current = true;
      try {
        form.requestSubmit();
      } finally {
        confirmed.current = false;
      }
    } finally {
      checking.current = false;
    }
  }

  return (
    <form action={action} onSubmit={onSubmit} className={className}>
      {children}
    </form>
  );
}
