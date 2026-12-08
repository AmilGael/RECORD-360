import { belongsToUser, isSyncErrorCode, type OfflineQueue, type QueuedRegistro, type SyncErrorCode } from "./types";
import { toFormData } from "./serialize";

export interface SyncDeps {
  queue: OfflineQueue;
  /** Signed-in user id. Only items matching this userId (plus legacy items without userId) are synced. */
  userId?: string;
  fetchFn?: typeof fetch;
  isOnline?: () => boolean;
  endpoint?: string;
  onChange?: () => void;
  // Called with each item's id once the server has accepted it (2xx). This is
  // the only proof of a seal: an item can also leave the queue by a discard.
  onAccepted?: (id: string) => void;
  // "blocked" (401) items are only worth retrying once the session may have
  // changed. Retry on app load or an explicit sync, and skip ordinary wakes.
  // "error" items require a change to their queue state.
  retryBlocked?: boolean;
  /** User-requested sync may bypass the scheduled delay for pending items. */
  force?: boolean;
}

export interface SyncResult {
  /** Items the server accepted (2xx) in this pass. */
  synced: number;
}

/**
 * Whether the page should re-fetch server data after a sync pass. Only when
 * the server accepted something: navigator.onLine stays true on a weak signal
 * or wifi without internet, and a refresh that cannot reach the server makes
 * Next fall back to a full navigation, which lands on the offline page.
 */
export function shouldRefreshAfterSync(result: SyncResult): boolean {
  return result.synced > 0;
}

const FIRST_RETRY_MS = 2_000;
const MAX_RETRY_MS = 60_000;
const REQUEST_TIMEOUT_MS = 5 * 60_000;

export function syncNeedsAttention(item: QueuedRegistro): boolean {
  return item.status === "blocked" || item.status === "error" || item.attempts >= 3;
}

let running: Promise<SyncResult> | undefined;
// A pass reads the queue once at its start. Merge kicks received while it runs
// so a new capture or a manual sync is still picked up before leaving the pass.
let rerunRequested = false;
let rerunForce = false;
let rerunBlocked = false;

export async function syncQueue(deps: SyncDeps): Promise<SyncResult> {
  const fetchFn = deps.fetchFn ?? fetch;
  const isOnline = deps.isOnline ?? (() => typeof navigator === "undefined" || navigator.onLine !== false);
  const endpoint = deps.endpoint ?? "/api/offline/registros";
  if (!isOnline()) return { synced: 0 };
  if (running) {
    rerunRequested = true;
    rerunForce ||= deps.force === true;
    rerunBlocked ||= deps.retryBlocked === true;
    return running;
  }

  const drain = async (): Promise<SyncResult> => {
    let synced = 0;
    let force = deps.force === true || rerunForce;
    let retryBlocked = deps.retryBlocked === true || rerunBlocked;
    do {
      rerunRequested = false;
      rerunForce = false;
      rerunBlocked = false;
      const items = (await deps.queue.all())
        .filter((item) =>
          belongsToUser(item, deps.userId) &&
          (item.status === "syncing" ||
            (item.status === "pending" && (force || (item.nextAttemptAt ?? 0) <= Date.now())) ||
            (item.status === "blocked" && retryBlocked)),
        )
        .sort((a, b) => a.clientCapturedAt.localeCompare(b.clientCapturedAt));
      for (const item of items) {
        if (!isOnline()) break;
        await deps.queue.update(item.id, { status: "syncing" });
        deps.onChange?.();
        if (await sendItem(deps.queue, item, fetchFn, endpoint)) {
          synced++;
          deps.onAccepted?.(item.id);
        }
        deps.onChange?.();
      }
      force = rerunForce;
      retryBlocked = rerunBlocked;
    } while (rerunRequested && isOnline());
    return { synced };
  };

  // Across tabs a browser lock distinguishes a live upload from a row left
  // "syncing" after a crash. Older browsers fall back to server idempotency.
  const locks = typeof window === "undefined" ? undefined : navigator.locks;
  running = Promise.resolve(locks ? locks.request("raphl:offline-sync", drain) : drain()).finally(() => {
    running = undefined;
    rerunRequested = false;
    rerunForce = false;
    rerunBlocked = false;
  });
  return running;
}

function postpone(queue: OfflineQueue, item: QueuedRegistro, errorCode?: SyncErrorCode) {
  const attempts = item.attempts + 1;
  const delay = Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** (attempts - 1));
  return queue.update(item.id, {
    status: "pending", attempts, nextAttemptAt: Date.now() + delay, errorCode, error: undefined,
  });
}

/** Posts one item and records the outcome on the queue. True only with a receipt. */
async function sendItem(queue: OfflineQueue, item: QueuedRegistro, fetchFn: typeof fetch, endpoint: string): Promise<boolean> {
  try {
    const res = await fetchFn(endpoint, {
      method: "POST", body: toFormData(item), redirect: "error",
      signal: AbortSignal.timeout?.(REQUEST_TIMEOUT_MS),
    });
    if (res.ok) {
      const receipt = await res.json();
      if (typeof receipt?.id !== "string" || !receipt.id) throw new Error("Missing sync receipt");
      await queue.remove(item.id);
      return true;
    }

    if (res.status === 401) {
      // The next app load or an explicit retry can send this again after login.
      await queue.update(item.id, { status: "blocked", errorCode: "session_expired", error: undefined });
    } else if (res.status === 403) {
      await queue.update(item.id, { status: "error", errorCode: "forbidden", error: undefined });
    } else if (res.status >= 500 || res.status === 408 || res.status === 429) {
      const body = await res.json().catch(() => null);
      await postpone(queue, item, isSyncErrorCode(body?.errorCode) ? body.errorCode : undefined);
    } else {
      // Keep rejected payloads for inspection and explicit retry or discard.
      const body = await res.json().catch(() => null);
      const code = isSyncErrorCode(body?.errorCode) ? body.errorCode : "generic";
      await queue.update(item.id, { status: "error", errorCode: code, error: undefined });
    }
  } catch {
    // Keep the original payload, including attachments, through network
    // failures and ambiguous responses. Replays use the original key.
    await postpone(queue, item);
  }
  return false;
}
