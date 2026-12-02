import { announceAccepted } from "./capture-status";

export const SYNC_PROGRESS_EVENT = "raphl:sync-progress";

type SyncMessage = { kind: "progress" } | { kind: "accepted"; id: string };
let channel: BroadcastChannel | undefined;

function syncChannel() {
  if (typeof BroadcastChannel === "undefined") return undefined;
  return channel ??= new BroadcastChannel("raphl:offline-sync");
}

export function announceSyncProgress() {
  window.dispatchEvent(new Event(SYNC_PROGRESS_EVENT));
  syncChannel()?.postMessage({ kind: "progress" } satisfies SyncMessage);
}

export function announceSyncAccepted(id: string) {
  announceAccepted(id);
  syncChannel()?.postMessage({ kind: "accepted", id } satisfies SyncMessage);
}

export function listenForOtherTabs(onAccepted: () => void) {
  const channel = syncChannel();
  function receive({ data }: MessageEvent<SyncMessage>) {
    if (data?.kind === "accepted" && typeof data.id === "string") {
      announceAccepted(data.id);
      onAccepted();
    }
    if (data?.kind === "accepted" || data?.kind === "progress") {
      window.dispatchEvent(new Event(SYNC_PROGRESS_EVENT));
    }
  }
  channel?.addEventListener("message", receive);
  return () => channel?.removeEventListener("message", receive);
}
