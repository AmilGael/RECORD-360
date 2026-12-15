import type { IDBPDatabase } from "idb";
import { openOfflineDb, REGISTRO_STORE } from "./db";
import type { OfflineQueue, QueuedRegistro } from "./types";

const STORE = REGISTRO_STORE;

export class IndexedDbQueue implements OfflineQueue {
  private dbPromise: Promise<IDBPDatabase>;

  constructor(dbName = "raphl-offline") {
    // "raphl-offline" and the "raphl:" event names are stable internal identifiers
    // (persisted in users' IndexedDB / wired across components). They intentionally
    // keep the old prefix after the Raphl→Raphel brand rename — renaming them would
    // orphan queued offline entries on user devices. Version 2 adds a second store;
    // the upgrade keeps this one.
    this.dbPromise = openOfflineDb(dbName);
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
