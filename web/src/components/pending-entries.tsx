"use client";

import { useEffect, useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { IndexedDbQueue } from "@/lib/offline/queue";
import { syncNeedsAttention } from "@/lib/offline/sync";
import type { QueuedRegistro } from "@/lib/offline/types";
import { syncErrorText, type SyncErrorLabels } from "@/lib/offline/capture-status";

let queue: IndexedDbQueue | null = null;
function getQueue(): IndexedDbQueue { return queue ??= new IndexedDbQueue(); }

type T = {
  syncTitle: string;
  pendingOne: string;
  syncing: string;
  retry: string;
  discard: string;
  discardTitle: string;
  discardBody: string;
  cancel: string;
  errorTitle: string;
  blockedTitle: string;
  retryScheduled: string;
  errors: SyncErrorLabels;
};

// Entries on this phone for this partida. Once the server accepts them,
// the global sync provider refreshes the timeline.
export function PendingEntries({ partidaId, t }: { partidaId: string; t: T }) {
  const [items, setItems] = useState<QueuedRegistro[]>([]);
  useEffect(() => {
    let active = true;
    function reload() {
      void getQueue().forPartida(partidaId).then((rows) => {
        if (active) setItems(rows);
      }).catch(() => {});
    }
    reload();
    window.addEventListener("raphl:queue-changed", reload);
    window.addEventListener("raphl:sync-progress", reload);
    return () => {
      active = false;
      window.removeEventListener("raphl:queue-changed", reload);
      window.removeEventListener("raphl:sync-progress", reload);
    };
  }, [partidaId]);

  function queueChanged() {
    window.dispatchEvent(new Event("raphl:queue-changed"));
  }

  function retry(id: string) {
    void getQueue().update(id, {
      status: "pending", attempts: 0, nextAttemptAt: undefined, errorCode: undefined, error: undefined,
    }).then(queueChanged).catch(() => {});
  }

  if (!items.length) return null;

  return (
    <div className="queued-entries">
      <div className="form-label">{t.syncTitle}</div>
      {items.map((item) => {
        const needsAttention = syncNeedsAttention(item);
        const stalled = item.status === "pending" && needsAttention;
        const error = item.status === "blocked"
          ? t.blockedTitle
          : [t.errorTitle, syncErrorText(item, t.errors)].filter(Boolean).join(": ");

        return (
          <div key={item.id} className={`card queued-entry${needsAttention ? " needs-attention" : ""}`}>
            {item.text && <p>{item.text}</p>}
            <div className="kicker text-steel">
              {t.pendingOne}
              {item.status === "syncing" && ` · ${t.syncing}`}
              {item.attachments.length > 0 && ` · ${item.attachments.length}`}
            </div>
            {needsAttention && item.status !== "syncing" && (
              <p className="queued-entry-error">{error}{stalled && <span>{t.retryScheduled}</span>}</p>
            )}
            {(stalled || item.status === "error") && (
              <div className="queued-entry-actions">
                <button type="button" className="btn btn-ghost" onClick={() => retry(item.id)}>{t.retry}</button>
                {item.status === "error" && (
                  <ConfirmDialog
                    action={async () => {
                      await getQueue().remove(item.id);
                      queueChanged();
                    }}
                    fields={{}}
                    trigger={t.discard}
                    title={t.discardTitle}
                    body={t.discardBody}
                    confirmLabel={t.discard}
                    cancelLabel={t.cancel}
                  />
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
