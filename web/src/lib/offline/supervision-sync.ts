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

export type SupervisionStoreLike = Pick<SupervisionDraftStore, "all" | "put" | "remove">;

export function supervisionNeedsAttention(draft: SupervisionDraft): boolean {
  return draft.status === "blocked" || draft.status === "error" || draft.attempts >= 3;
}

export function canRetrySupervisionDraft(draft: SupervisionDraft): boolean {
  return draft.status !== "error" || draft.errorCode === "signature_missing";
}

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
  store: SupervisionStoreLike,
  draft: SupervisionDraft,
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  const photos = draft.observations.flatMap((observation) => observation.photos);
  const byId = new Map(photos.map((photo) => [photo.clientPhotoId, photo]));
  const verifiedSet = new Set(draft.verifiedPhotoIds ?? []);
  let current = draft;
  try {
    const unverifiedPhotos = photos.filter((photo) => !verifiedSet.has(photo.clientPhotoId));
    if (unverifiedPhotos.length > 0) {
      const grantRes = await fetchFn("/api/supervisiones/uploads", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          projectId: current.projectId,
          idempotencyKey: current.id,
          photos: unverifiedPhotos.map((photo) => ({
            clientPhotoId: photo.clientPhotoId,
            size: photo.view.size,
            pdfSize: photo.pdf.size,
          })),
        }),
      });
      if (!grantRes.ok) {
        await fail(store, current, (await readJson(grantRes)).errorCode, grantRes.status);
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
        const batchIds = batch.map((item) => item.clientPhotoId);
        const confirmRes = await fetchFn("/api/supervisiones/uploads/confirm", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            projectId: current.projectId,
            idempotencyKey: current.id,
            clientPhotoIds: batchIds,
          }),
        });
        if (!confirmRes.ok) {
          await fail(store, current, (await readJson(confirmRes)).errorCode, confirmRes.status);
          return false;
        }
        for (const id of batchIds) verifiedSet.add(id);
        current = { ...current, verifiedPhotoIds: [...verifiedSet] };
        await store.put(current);
      }
    }

    const syncRes = await fetchFn("/api/supervisiones/sync", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        projectId: current.projectId,
        idempotencyKey: current.id,
        startedAt: current.startedAt,
        clientCapturedAt: current.clientCapturedAt ?? new Date().toISOString(),
        observations: current.observations.map((observation) => ({
          segmentId: observation.segmentId,
          priority: observation.priority,
          description: observation.description,
          photos: observation.photos.map((photo) => ({ clientPhotoId: photo.clientPhotoId })),
        })),
      }),
    });
    if (!syncRes.ok) {
      const body = await readJson(syncRes);
      if (Array.isArray(body.missing) && body.missing.length > 0) {
        const missingSet = new Set(body.missing);
        current = {
          ...current,
          verifiedPhotoIds: (current.verifiedPhotoIds ?? []).filter((id) => !missingSet.has(id)),
        };
      }
      await fail(store, current, body.errorCode, syncRes.status);
      return false;
    }
    const receipt = await readJson(syncRes);
    if (typeof receipt.id !== "string" || !receipt.id) throw new Error("missing receipt");
    await store.remove(current.id);
    return true;
  } catch {
    await fail(store, current, "generic", 0);
    return false;
  }
}

async function fail(store: SupervisionStoreLike, draft: SupervisionDraft, errorCode: string | undefined, status: number) {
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
let rerunRequested = false;
let rerunForce = false;
let rerunBlocked = false;

export interface SyncSupervisionDeps {
  store: SupervisionStoreLike;
  userId: string;
  fetchFn?: typeof fetch;
  isOnline?: () => boolean;
  onChange?: () => void;
  /** Retry "blocked" (401) and recoverable "signature_missing" drafts. */
  retryBlocked?: boolean;
  /** User-requested sync bypasses backoff and retries recoverable drafts. */
  force?: boolean;
}

export async function syncSupervisionQueue(deps: SyncSupervisionDeps): Promise<number> {
  const online = deps.isOnline ?? (() => typeof navigator === "undefined" || navigator.onLine !== false);
  if (!online()) return 0;
  if (running) {
    rerunRequested = true;
    rerunForce ||= deps.force === true;
    rerunBlocked ||= deps.retryBlocked === true;
    return running;
  }

  const run = async () => {
    let synced = 0;
    let force = deps.force === true || rerunForce;
    let retryBlocked = deps.retryBlocked === true || rerunBlocked;
    do {
      rerunRequested = false;
      rerunForce = false;
      rerunBlocked = false;
      const now = Date.now();
      const drafts = (await deps.store.all()).filter((draft) =>
        draft.userId === deps.userId && (
          draft.status === "syncing" ||
          (draft.status === "pending" && (force || (draft.nextAttemptAt ?? 0) <= now)) ||
          (draft.status === "blocked" && retryBlocked) ||
          (draft.status === "error" && draft.errorCode === "signature_missing" && (force || retryBlocked))
        ),
      );
      for (const draft of drafts) {
        if (!online()) break;
        const activeDraft: SupervisionDraft = { ...draft, status: "syncing", errorCode: undefined };
        await deps.store.put(activeDraft);
        deps.onChange?.();
        if (await syncSupervisionDraft(deps.store, activeDraft, deps.fetchFn)) synced += 1;
        deps.onChange?.();
      }
      force = rerunForce;
      retryBlocked = rerunBlocked;
    } while (rerunRequested && online());
    return synced;
  };
  running = run().finally(() => {
    running = undefined;
    rerunRequested = false;
    rerunForce = false;
    rerunBlocked = false;
  });
  return running;
}
