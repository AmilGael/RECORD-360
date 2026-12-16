import { describe, expect, it, vi } from "vitest";
import {
  canRetrySupervisionDraft,
  supervisionNeedsAttention,
  syncSupervisionQueue,
  type SupervisionStoreLike,
} from "@/lib/offline/supervision-sync";
import { unsyncedSupervisionCountForUser } from "@/lib/offline/supervision-queue";
import type { SupervisionDraft } from "@/lib/offline/supervision-types";

class InMemorySupervisionStore implements SupervisionStoreLike {
  private map = new Map<string, SupervisionDraft>();

  async all() {
    return [...this.map.values()];
  }

  async put(draft: SupervisionDraft) {
    this.map.set(draft.id, draft);
  }

  async remove(id: string) {
    this.map.delete(id);
  }
}

function makeDraft(overrides: Partial<SupervisionDraft> = {}): SupervisionDraft {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    userId: "user-1",
    projectId: "proj-1",
    startedAt: "2026-12-14T12:00:00.000Z",
    clientCapturedAt: "2026-12-14T12:05:00.000Z",
    observations: [
      {
        clientId: "obs-1",
        segmentId: null,
        priority: "CRITICAL",
        description: "Grieta",
        photos: [
          {
            clientPhotoId: "ph-1",
            view: new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }),
            pdf: new Blob([new Uint8Array([4, 5])], { type: "image/jpeg" }),
          },
        ],
      },
    ],
    status: "pending",
    attempts: 0,
    ...overrides,
  };
}

function okSyncFetch(): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/supervisiones/uploads") {
      return Response.json({
        photos: [
          {
            clientPhotoId: "ph-1",
            view: { url: "/api/supervisiones/uploads/put?part=view", key: "v.jpg" },
            pdf: { url: "/api/supervisiones/uploads/put?part=pdf", key: "p.jpg" },
            verified: false,
          },
        ],
      });
    }
    if (url.startsWith("/api/supervisiones/uploads/put")) {
      return new Response(null, { status: 204 });
    }
    if (url === "/api/supervisiones/uploads/confirm") {
      return Response.json({ ok: true });
    }
    if (url === "/api/supervisiones/sync") {
      return Response.json({ id: "sup-1", created: true });
    }
    return new Response(null, { status: 404 });
  }) as unknown as typeof fetch;
}

describe("supervision offline sync", () => {
  it("retries blocked drafts only when retryBlocked is true", async () => {
    const store = new InMemorySupervisionStore();
    await store.put(makeDraft({ status: "blocked", errorCode: "session_expired" }));
    const fetchFn = okSyncFetch();

    expect(await syncSupervisionQueue({ store, userId: "user-1", fetchFn, isOnline: () => true })).toBe(0);
    expect(fetchFn).not.toHaveBeenCalled();

    expect(await syncSupervisionQueue({ store, userId: "user-1", fetchFn, isOnline: () => true, retryBlocked: true })).toBe(1);
    expect(await store.all()).toHaveLength(0);
  });

  it("retries signature_missing errors on force or retryBlocked, but leaves forbidden errors alone", async () => {
    const store = new InMemorySupervisionStore();
    await store.put(makeDraft({ id: "11111111-1111-1111-1111-111111111111", status: "error", errorCode: "signature_missing" }));
    await store.put(makeDraft({ id: "22222222-2222-2222-2222-222222222222", status: "error", errorCode: "forbidden" }));
    const fetchFn = okSyncFetch();

    expect(await syncSupervisionQueue({ store, userId: "user-1", fetchFn, isOnline: () => true })).toBe(0);
    expect(await syncSupervisionQueue({ store, userId: "user-1", fetchFn, isOnline: () => true, force: true })).toBe(1);

    const remaining = await store.all();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].errorCode).toBe("forbidden");
  });

  it("bypasses pending backoff when force is true", async () => {
    const store = new InMemorySupervisionStore();
    await store.put(makeDraft({ status: "pending", nextAttemptAt: Date.now() + 60_000 }));
    const fetchFn = okSyncFetch();

    expect(await syncSupervisionQueue({ store, userId: "user-1", fetchFn, isOnline: () => true })).toBe(0);
    expect(await syncSupervisionQueue({ store, userId: "user-1", fetchFn, isOnline: () => true, force: true })).toBe(1);
    expect(await store.all()).toHaveLength(0);
  });

  it("includes blocked drafts in attention and allows retrying signature_missing", () => {
    expect(supervisionNeedsAttention(makeDraft({ status: "blocked" }))).toBe(true);
    expect(supervisionNeedsAttention(makeDraft({ status: "error" }))).toBe(true);
    expect(supervisionNeedsAttention(makeDraft({ status: "pending", attempts: 3 }))).toBe(true);
    expect(supervisionNeedsAttention(makeDraft({ status: "pending", attempts: 1 }))).toBe(false);

    expect(canRetrySupervisionDraft(makeDraft({ status: "blocked" }))).toBe(true);
    expect(canRetrySupervisionDraft(makeDraft({ status: "error", errorCode: "signature_missing" }))).toBe(true);
    expect(canRetrySupervisionDraft(makeDraft({ status: "error", errorCode: "forbidden" }))).toBe(false);
  });

  it("counts only non-draft supervisions for the signed-in user", async () => {
    const store = new InMemorySupervisionStore();
    await store.put(makeDraft({ id: "a", userId: "u1", status: "draft" }));
    await store.put(makeDraft({ id: "b", userId: "u1", status: "pending" }));
    await store.put(makeDraft({ id: "c", userId: "u1", status: "blocked" }));
    await store.put(makeDraft({ id: "d", userId: "u2", status: "pending" }));

    expect(await unsyncedSupervisionCountForUser(store, "u1")).toBe(2);
    expect(await unsyncedSupervisionCountForUser(store, "u2")).toBe(1);
    expect(await unsyncedSupervisionCountForUser(store, "u3")).toBe(0);
  });
});
