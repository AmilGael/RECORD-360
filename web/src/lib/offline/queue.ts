import { openDB, type IDBPDatabase } from "idb";
import { belongsToUser, type OfflineQueue, type QueuedRegistro } from "./types";

const STORE = "registros";

export class IndexedDbQueue implements OfflineQueue {
  private dbPromise: Promise<IDBPDatabase>;

  constructor(dbName = "raphl-offline") {
    // "raphl-offline" and the "raphl:" event names are stable internal identifiers
    // (persisted in users' IndexedDB / wired across components). They intentionally
    // keep the old prefix after the Raphl→Raphel brand rename — renaming them would
    // orphan queued offline entries on user devices.
    this.dbPromise = openDB(dbName, 1, {
      upgrade(db) {
        const s = db.createObjectStore(STORE, { keyPath: "id" });
        s.createIndex("partidaId", "partidaId");
      },
    });
  }

  private db() {
    return this.dbPromise;
  }

  async enqueue(item: QueuedRegistro) {
    await (await this.db()).put(STORE, item);
  }

  async all() {
    return (await (await this.db()).getAll(STORE)) as QueuedRegistro[];
  }

  async forPartida(partidaId: string) {
    return (await (await this.db()).getAllFromIndex(
      STORE,
      "partidaId",
      partidaId,
    )) as QueuedRegistro[];
  }

  async update(id: string, patch: Partial<QueuedRegistro> | ((item: QueuedRegistro) => Partial<QueuedRegistro> | null)) {
    const db = await this.db();
    const tx = db.transaction(STORE, "readwrite");
    const cur = (await tx.store.get(id)) as QueuedRegistro | undefined;
    const changes = cur && (typeof patch === "function" ? patch(cur) : patch);
    if (changes) await tx.store.put({ ...cur, ...changes });
    await tx.done;
  }

  async remove(id: string) {
    await (await this.db()).delete(STORE, id);
  }

  async pendingCount() {
    return (await this.all()).filter((i) => i.status !== "syncing").length;
  }
}

// Test/SSR-safe in-memory implementation.
export class InMemoryQueue implements OfflineQueue {
  private map = new Map<string, QueuedRegistro>();

  async enqueue(i: QueuedRegistro) {
    this.map.set(i.id, i);
  }

  async all() {
    return [...this.map.values()];
  }

  async forPartida(p: string) {
    return [...this.map.values()].filter((i) => i.partidaId === p);
  }

  async update(id: string, patch: Partial<QueuedRegistro>) {
    const c = this.map.get(id);
    if (c) this.map.set(id, { ...c, ...patch });
  }

  async remove(id: string) {
    this.map.delete(id);
  }

  async pendingCount() {
    return [...this.map.values()].filter((i) => i.status !== "syncing").length;
  }
}

/** How long a pre-scoping item without a `userId` is kept before deletion. */
export const UNOWNED_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Delete queued items that carry no `userId` (queued before user scoping) and
 * were captured more than 30 days ago. Such items belong to nobody (see
 * belongsToUser), so they can never sync; this keeps them from lingering on a
 * shared device. Items with an unreadable capture time are treated as stale.
 */
export async function purgeStaleUnowned(queue: OfflineQueue, now = Date.now()): Promise<number> {
  const stale = (await queue.all()).filter((item) => {
    if (item.userId) return false;
    const captured = Date.parse(item.clientCapturedAt);
    return !Number.isFinite(captured) || now - captured > UNOWNED_MAX_AGE_MS;
  });
  for (const item of stale) await queue.remove(item.id);
  return stale.length;
}

/**
 * Number of `userId`'s items still waiting on the server. Accepted items are
 * removed from the queue as soon as the server returns a receipt, so every
 * item left here for this user is unsynced.
 */
export async function unsyncedCountForUser(queue: OfflineQueue, userId: string): Promise<number> {
  return (await queue.all()).filter((item) => belongsToUser(item, userId)).length;
}
