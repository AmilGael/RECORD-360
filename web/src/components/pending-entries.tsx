"use client";

import { useEffect, useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { IndexedDbQueue } from "@/lib/offline/queue";
import { SYNC_PROGRESS_EVENT } from "@/lib/offline/sync-events";
import { attachmentKindForType } from "@/lib/storage/upload-types";
import { syncNeedsAttention } from "@/lib/offline/sync";
import { belongsToUser, type QueuedAttachment, type QueuedRegistro } from "@/lib/offline/types";
import { hasRecoverableReminder, syncErrorText, type SyncErrorLabels } from "@/lib/offline/capture-status";

let queue: IndexedDbQueue | null = null;
function getQueue(): IndexedDbQueue { return queue ??= new IndexedDbQueue(); }

type T = {
  syncTitle: string;
  pendingOne: string;
  syncing: string;
  retry: string;
  removeUnsupported: string;
  sendWithoutReminder?: string;
  discard: string;
  discardTitle: string;
  discardBody: string;
  cancel: string;
  errorTitle: string;
  blockedTitle: string;
  retryScheduled: string;
  errors: SyncErrorLabels;
  attachmentCountOne?: string;
  attachmentsCount?: string;
};

const retryPatch = {
  status: "pending", attempts: 0, nextAttemptAt: undefined, errorCode: undefined, error: undefined,
} satisfies Partial<QueuedRegistro>;

function isUnsupported(file: QueuedAttachment) {
  return file.blob.size > 0 && !attachmentKindForType(file.blob.type);
}

function recoverableFiles(item: QueuedRegistro) {
  if (item.status !== "error" || (item.errorCode && item.errorCode !== "file_type")) return [];
  if (!item.text?.trim() && !item.attachments.some((file) => file.blob.size > 0 && !isUnsupported(file))) return [];
  return item.attachments.filter(isUnsupported);
}

// Entries on this phone for this partida. Once the server accepts them,
// the global sync provider refreshes the timeline.
export function PendingEntries({ partidaId, userId, t }: { partidaId: string; userId: string; t: T }) {
  const [items, setItems] = useState<QueuedRegistro[]>([]);
  useEffect(() => {
    let active = true;
    function reload() {
      void getQueue().forPartida(partidaId).then((rows) => {
        if (active) setItems(rows.filter((row) => belongsToUser(row, userId)));
      }).catch(() => {});
    }
    reload();
    window.addEventListener("raphl:queue-changed", reload);
    window.addEventListener(SYNC_PROGRESS_EVENT, reload);
    return () => {
      active = false;
      window.removeEventListener("raphl:queue-changed", reload);
      window.removeEventListener(SYNC_PROGRESS_EVENT, reload);
    };
  }, [partidaId, userId]);

  function queueChanged() {
    window.dispatchEvent(new Event("raphl:queue-changed"));
  }

  function retry(id: string) {
    void getQueue().update(id, (item) => (!belongsToUser(item, userId) || item.status === "syncing") ? null : retryPatch)
      .then(queueChanged).catch(() => {});
  }

  function removeUnsupported(id: string) {
    void getQueue().update(id, (item) => (belongsToUser(item, userId) && recoverableFiles(item).length)
      ? { ...retryPatch, attachments: item.attachments.filter((file) => !isUnsupported(file)) }
      : null).then(queueChanged).catch(() => {});
  }

  function removeReminder(id: string) {
    void getQueue().update(id, (item) => (belongsToUser(item, userId) && hasRecoverableReminder(item))
      ? { ...retryPatch, reminderDueAt: null }
      : null).then(queueChanged).catch(() => {});
  }

  if (!items.length) return null;

  return (
    <div className="queued-entries">
      <div className="form-label">{t.syncTitle}</div>
      {items.map((item) => {
        const needsAttention = syncNeedsAttention(item);
        const stalled = item.status === "pending" && needsAttention;
        const unsupported = recoverableFiles(item);
        const error = item.status === "blocked"
          ? t.blockedTitle
          : [t.errorTitle, syncErrorText(item, t.errors)].filter(Boolean).join(": ");

        const attachmentLabel = item.attachments.length === 1
          ? (t.attachmentCountOne ?? "1 adjunto")
          : (t.attachmentsCount ?? "{n} adjuntos").replace("{n}", String(item.attachments.length));

        return (
          <div key={item.id} className={`card queued-entry${needsAttention ? " needs-attention" : ""}`}>
            {item.text && <p className="text-sm">{item.text}</p>}
            <div className="kicker text-steel tabular">
              {t.pendingOne}
              {item.status === "syncing" && ` · ${t.syncing}`}
              {item.attachments.length > 0 && ` · ${attachmentLabel}`}
            </div>
            {needsAttention && item.status !== "syncing" && (
              <p role="alert" className="queued-entry-error text-sm">{error}{stalled && <span>{t.retryScheduled}</span>}</p>
            )}
            {(stalled || item.status === "error" || item.status === "blocked") && (
              <div className="queued-entry-actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => retry(item.id)}>{t.retry}</button>
                {unsupported.length > 0 && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeUnsupported(item.id)}>
                    {t.removeUnsupported} ({unsupported.map((file) => file.filename).join(", ")})
                  </button>
                )}
                {hasRecoverableReminder(item) && t.sendWithoutReminder && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeReminder(item.id)}>
                    {t.sendWithoutReminder}
                  </button>
                )}
                {item.status === "error" && (
                  <ConfirmDialog
                    action={async () => {
                      await getQueue().remove(item.id);
                      queueChanged();
                    }}
                    fields={{}}
                    trigger={t.discard}
                    triggerClassName="btn btn-danger-soft btn-sm"
                    title={t.discardTitle}
                    body={t.discardBody}
                    confirmLabel={t.discard}
                    cancelLabel={t.cancel}
                    variant="danger"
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
