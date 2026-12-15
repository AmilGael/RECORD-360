import { MAX_CONFIRM_BATCH } from "@/lib/supervision/limits";
import { mapPool, putPhoto } from "@/lib/supervision/upload-client";
import type { SupervisionDraftStore } from "./supervision-queue";
import type { DraftPhoto, SupervisionDraft } from "./supervision-types";

type GrantPhoto = {
  clientPhotoId: string;
  view: { url: string; key: string };
  pdf: { url: string; key: string };
  verified?: boolean;
};

const RETRYABLE = new Set(["session_expired", "generic", "not_ready"]);

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function readJson(response: Response): Promise<{ errorCode?: string; id?: string; missing?: string[] }> {
  return response.json().catch(() => ({}));
}

/**
 * Uploads one pending supervision. The grant URL is either an R2 PUT or the
 * local one-photo route; the bytes go to that URL either way. Confirm checks
 * each batch of 20. Sync sends no file bytes.
 */
export async function syncSupervisionDraft(
  store: SupervisionDraftStore,
  draft: SupervisionDraft,
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  const photos = draft.observations.flatMap((observation) => observation.photos);
  const byId = new Map(photos.map((photo) => [photo.clientPhotoId, photo]));
  try {
    const grantRes = await fetchFn("/api/supervisiones/uploads", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        projectId: draft.projectId,
        idempotencyKey: draft.id,
        photos: photos.map((photo) => ({
          clientPhotoId: photo.clientPhotoId,
          size: photo.view.size,
          pdfSize: photo.pdf.size,
        })),
      }),
    });
    if (!grantRes.ok) {
      await fail(store, draft, (await readJson(grantRes)).errorCode, grantRes.status);
      return false;
    }
    const grant = (await grantRes.json()) as { photos: GrantPhoto[] };

    for (const batch of chunks(grant.photos, MAX_CONFIRM_BATCH)) {
      const uploads: Array<{ url: string; body: Blob }> = [];
      for (const item of batch) {
        if (item.verified) continue;
        const photo: DraftPhoto | undefined = byId.get(item.clientPhotoId);
        if (!photo) throw new Error("missing photo");
        uploads.push({ url: item.view.url, body: photo.view }, { url: item.pdf.url, body: photo.pdf });
      }
      await mapPool(uploads, 4, (item) => putPhoto(item.url, item.body, fetchFn));
      const confirmRes = await fetchFn("/api/supervisiones/uploads/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          projectId: draft.projectId,
          idempotencyKey: draft.id,
          clientPhotoIds: batch.map((item) => item.clientPhotoId),
        }),
      });
      if (!confirmRes.ok) {
        await fail(store, draft, (await readJson(confirmRes)).errorCode, confirmRes.status);
        return false;
      }
    }

    const syncRes = await fetchFn("/api/supervisiones/sync", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        projectId: draft.projectId,
        idempotencyKey: draft.id,
        startedAt: draft.startedAt,
        clientCapturedAt: draft.clientCapturedAt ?? new Date().toISOString(),
        observations: draft.observations.map((observation) => ({
          segmentId: observation.segmentId,
          priority: observation.priority,
          description: observation.description,
          photos: observation.photos.map((photo) => ({ clientPhotoId: photo.clientPhotoId })),
        })),
      }),
    });
    if (!syncRes.ok) {
      await fail(store, draft, (await readJson(syncRes)).errorCode, syncRes.status);
      return false;
    }
    const receipt = await readJson(syncRes);
    if (typeof receipt.id !== "string" || !receipt.id) throw new Error("missing receipt");
    await store.remove(draft.id);
    return true;
  } catch {
    await fail(store, draft, "generic", 0);
    return false;
  }
}

async function fail(store: SupervisionDraftStore, draft: SupervisionDraft, errorCode: string | undefined, status: number) {
  const code = errorCode || "generic";
  if (status === 401 || code === "session_expired") {
    await store.put({ ...draft, status: "blocked", errorCode: "session_expired" });
    return;
  }
  if (code === "signature_missing" || code === "forbidden" || status === 403 || status === 409 && code === "signature_missing") {
    await store.put({ ...draft, status: "error", errorCode: code === "forbidden" ? "forbidden" : code });
    return;
  }
  if (RETRYABLE.has(code) || status >= 500 || status === 0 || status === 429) {
    const attempts = draft.attempts + 1;
    await store.put({
      ...draft,
      status: "pending",
      attempts,
      errorCode: code,
      nextAttemptAt: Date.now() + Math.min(60_000, 2_000 * 2 ** (attempts - 1)),
    });
    return;
  }
  await store.put({ ...draft, status: "error", errorCode: code });
}

let running: Promise<number> | undefined;

export async function syncSupervisionQueue(deps: {
  store: SupervisionDraftStore;
  userId: string;
  fetchFn?: typeof fetch;
  isOnline?: () => boolean;
}): Promise<number> {
  if (running) return running;
  const run = async () => {
    const online = deps.isOnline ?? (() => typeof navigator === "undefined" || navigator.onLine !== false);
    if (!online()) return 0;
    let synced = 0;
    const drafts = (await deps.store.all()).filter((draft) =>
      draft.userId === deps.userId &&
      (draft.status === "pending" || draft.status === "syncing") &&
      (draft.nextAttemptAt ?? 0) <= Date.now(),
    );
    for (const draft of drafts) {
      if (!online()) break;
      await deps.store.put({ ...draft, status: "syncing" });
      if (await syncSupervisionDraft(deps.store, draft, deps.fetchFn)) synced += 1;
    }
    return synced;
  };
  running = run().finally(() => {
    running = undefined;
  });
  return running;
}
