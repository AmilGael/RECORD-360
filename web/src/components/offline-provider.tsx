"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, RotateCw } from "@/components/icons";
import { IndexedDbQueue, claimUnownedItems } from "@/lib/offline/queue";
import { shouldRefreshAfterSync, syncNeedsAttention, syncQueue } from "@/lib/offline/sync";
import { belongsToUser } from "@/lib/offline/types";
import { SYNC_PROGRESS_EVENT, announceSyncAccepted, announceSyncProgress, listenForOtherTabs } from "@/lib/offline/sync-events";

type SyncCopy = { queuedOne: string; queuedMany: string; syncNow: string; syncing: string };

export function OfflineProvider({ userId, t }: { userId: string; t: SyncCopy }) {
  const router = useRouter();
  const syncNow = useRef<(() => void) | null>(null);
  const [state, setState] = useState({ count: 0, canSync: false, syncing: false, attention: false });

  useEffect(() => {
    const queue = new IndexedDbQueue();
    let active = true;
    let inFlight = 0;
    let timer: number | undefined;
    let refreshPending = false;

    async function readQueue() {
      const items = (await queue.all()).filter((item) => belongsToUser(item, userId));
      if (active) setState({
        count: items.length,
        canSync: navigator.onLine && items.some((item) => item.status !== "error"),
        syncing: navigator.onLine && items.some((item) => item.status === "syncing"),
        attention: items.some(syncNeedsAttention),
      });
      return items;
    }

    function onProgress() {
      void readQueue().catch(() => {});
    }

    function refreshAccepted() {
      refreshPending = true;
      if (navigator.onLine) {
        refreshPending = false;
        router.refresh();
      }
    }

    async function kick(options: { retryBlocked?: boolean; force?: boolean } = {}) {
      window.clearTimeout(timer);
      inFlight++;
      try {
        const result = await syncQueue({ queue, userId, onChange: announceSyncProgress, onAccepted: announceSyncAccepted, ...options });
        if (active && inFlight === 1 && shouldRefreshAfterSync(result)) refreshAccepted();
      } finally {
        inFlight--;
        if (active && inFlight === 0) {
          const items = await readQueue();
          const next = Math.min(...items.flatMap((item) => item.status === "pending" ? [item.nextAttemptAt ?? 0] : []));
          if (active && inFlight === 0 && navigator.onLine && Number.isFinite(next)) {
            // Even a just-queued item with no delay may land between passes.
            timer = window.setTimeout(wake, Math.max(50, next - Date.now()));
          }
        }
      }
    }

    function wake() {
      onProgress();
      if (refreshPending && navigator.onLine) refreshAccepted();
      void kick().catch(() => {});
    }

    syncNow.current = () => { void kick({ force: true, retryBlocked: true }).catch(() => {}); };
    void (async () => {
      // Pre-scoping items without an owner go to this user once (prior behavior).
      await claimUnownedItems(queue, userId).catch(() => {});
      // Read first so persisted rows are visible while the first sync is in flight.
      await readQueue().catch(() => {});
      // Mount follows app load/login. Ordinary events leave auth-blocked items alone.
      await kick({ retryBlocked: true }).catch(() => {});
    })();
    const stopListening = listenForOtherTabs(refreshAccepted);
    window.addEventListener(SYNC_PROGRESS_EVENT, onProgress);
    window.addEventListener("online", wake);
    window.addEventListener("offline", wake);
    window.addEventListener("focus", wake);
    window.addEventListener("raphl:queue-changed", wake);
    return () => {
      active = false;
      syncNow.current = null;
      window.clearTimeout(timer);
      stopListening();
      window.removeEventListener(SYNC_PROGRESS_EVENT, onProgress);
      window.removeEventListener("online", wake);
      window.removeEventListener("offline", wake);
      window.removeEventListener("focus", wake);
      window.removeEventListener("raphl:queue-changed", wake);
    };
  }, [router, userId]);

  if (!state.count) return null;
  const label = (state.count === 1 ? t.queuedOne : t.queuedMany).replace("{count}", String(state.count));

  return (
    <div className={`offline-sync-bar${state.attention ? " needs-attention" : ""}`}>
      <div className="offline-sync-inner">
        <span role="status" className="offline-sync-status">
          {state.attention ? <AlertTriangle size={15} /> : <RotateCw size={15} />}
          {label}
        </span>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={!state.canSync || state.syncing}
          aria-busy={state.syncing}
          onClick={() => syncNow.current?.()}
        >
          {state.syncing ? t.syncing : t.syncNow}
        </button>
      </div>
    </div>
  );
}
