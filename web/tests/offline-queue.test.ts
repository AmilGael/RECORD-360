import { beforeEach, describe, expect, it, vi } from "vitest";
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { openDB } from "idb";
import { IndexedDbQueue, claimUnownedItems } from "@/lib/offline/queue";
import { syncQueue } from "@/lib/offline/sync";
import type { QueuedRegistro } from "@/lib/offline/types";

function item(id: string, partidaId = "p1"): QueuedRegistro {
  return {
    id,
    partidaId,
    text: "x",
    category: null,
    gpsLat: null,
    gpsLng: null,
    locationLabel: null,
    correctionOfId: null,
    replyToId: null,
    reminderDueAt: null,
    clientCapturedAt: new Date().toISOString(),
    attachments: [
      { blob: new Blob(["abc"], { type: "image/png" }), filename: "a.png", contentType: "image/png" },
    ],
    status: "pending",
    attempts: 0,
  };
}

describe("IndexedDbQueue", () => {
  let q: IndexedDbQueue;
  beforeEach(async () => {
    (globalThis as Record<string, unknown>).indexedDB = new IDBFactory();
    q = new IndexedDbQueue(`t-${Math.random()}`);
  });

  it("enqueues and reads back (blob round-trips)", async () => {
    await q.enqueue(item("a"));
    const all = await q.all();
    expect(all).toHaveLength(1);
    expect(await all[0].attachments[0].blob.text()).toBe("abc");
  });

  it("filters by partida", async () => {
    await q.enqueue(item("a", "p1"));
    await q.enqueue(item("b", "p2"));
    expect(await q.forPartida("p2")).toHaveLength(1);
  });

  it("updates and removes", async () => {
    await q.enqueue(item("a"));
    await q.update("a", { status: "error", error: "boom", attempts: 2 });
    expect((await q.all())[0].error).toBe("boom");
    await q.remove("a");
    expect(await q.all()).toHaveLength(0);
  });

  it("keeps a version 1 pending registro and still syncs it", async () => {
    const name = `upgrade-${Math.random()}`;
    const opened = await openDB(name, 1, {
      upgrade(db) {
        const store = db.createObjectStore("registros", { keyPath: "id" });
        store.createIndex("partidaId", "partidaId");
      },
    });
    await opened.put("registros", item("legacy"));
    opened.close();

    const upgraded = new IndexedDbQueue(name);
    expect((await upgraded.all()).map((row) => row.id)).toEqual(["legacy"]);
    expect((await upgraded.all())[0].status).toBe("pending");

    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ id: "server-1" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }));
    // A version 1 entry predates user scoping: the provider claims it for the
    // signed-in user before syncing.
    expect(await claimUnownedItems(upgraded, "u1")).toBe(1);
    const result = await syncQueue({ queue: upgraded, fetchFn, isOnline: () => true, force: true, userId: "u1" });
    expect(result.synced).toBe(1);
    expect(await upgraded.all()).toHaveLength(0);
    expect(fetchFn).toHaveBeenCalledOnce();
  });

  it("pendingCount counts pending + error (not syncing)", async () => {
    await q.enqueue(item("a"));
    await q.enqueue({ ...item("b"), status: "error" });
    await q.enqueue({ ...item("c"), status: "syncing" });
    expect(await q.pendingCount()).toBe(2);
  });
});
