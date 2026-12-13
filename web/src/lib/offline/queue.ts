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

/**
 * Give ownerless items (queued by builds before user scoping) to `userId`.
 * Earlier builds synced them for whoever was signed in, so the first user on
 * the device after the upgrade takes them over, once: the owner is written to
 * the item, so a later user on the same device never sees or sends them.
 * Current builds always stamp userId, so only legacy items are affected.
 */
export async function claimUnownedItems(queue: OfflineQueue, userId: string): Promise<number> {
  if (!userId) return 0;
  const unowned = (await queue.all()).filter((item) => !item.userId);
  for (const item of unowned) await queue.enqueue({ ...item, userId });
  return unowned.length;
}

/**
 * Number of `userId`'s items still waiting on the server. Accepted items are
 * removed from the queue as soon as the server returns a receipt, so every
 * item left here for this user is unsynced.
 */
export async function unsyncedCountForUser(queue: OfflineQueue, userId: string): Promise<number> {
  return (await queue.all()).filter((item) => belongsToUser(item, userId)).length;
}
