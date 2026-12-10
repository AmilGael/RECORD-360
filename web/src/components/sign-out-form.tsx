"use client";

import { useRef, type FormEvent, type ReactNode } from "react";
import { IndexedDbQueue, unsyncedCountForUser } from "@/lib/offline/queue";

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

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    if (confirmed.current) {
      confirmed.current = false;
      return;
    }
    e.preventDefault();
    const form = e.currentTarget;
    let count = 0;
    try {
      count = await unsyncedCountForUser(new IndexedDbQueue(), userId);
    } catch {
      count = 0; // no IndexedDB (private mode): nothing can be queued
    }
    if (count > 0 && !window.confirm(pendingConfirm.replace("{count}", String(count)))) return;
    confirmed.current = true;
    form.requestSubmit();
  }

  return (
    <form action={action} onSubmit={onSubmit} className={className}>
      {children}
    </form>
  );
}
