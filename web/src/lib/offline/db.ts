import { openDB, type IDBPDatabase } from "idb";

export const OFFLINE_DB_NAME = "raphl-offline";
export const OFFLINE_DB_VERSION = 2;
export const REGISTRO_STORE = "registros";
export const SUPERVISION_STORE = "supervisiones";

const open = new Map<string, Promise<IDBPDatabase>>();

/**
 * Version 2 adds the supervisiones store. A version 1 database keeps every
 * queued registro: the upgrade creates only the new store.
 */
export function openOfflineDb(name = OFFLINE_DB_NAME): Promise<IDBPDatabase> {
  const cached = open.get(name);
  if (cached) return cached;
  const promise = openDB(name, OFFLINE_DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        const registros = db.createObjectStore(REGISTRO_STORE, { keyPath: "id" });
        registros.createIndex("partidaId", "partidaId");
      }
      if (oldVersion < 2 && !db.objectStoreNames.contains(SUPERVISION_STORE)) {
        const supervisions = db.createObjectStore(SUPERVISION_STORE, { keyPath: "id" });
        supervisions.createIndex("projectId", "projectId");
      }
    },
  });
  open.set(name, promise);
  promise.catch(() => {
    if (open.get(name) === promise) open.delete(name);
  });
  return promise;
}

/** Tests that swap the IndexedDB factory need a fresh connection. */
export function forgetOfflineDb(name: string) {
  open.delete(name);
}
