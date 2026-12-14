export interface QueuedAttachment {
  blob: Blob;
  filename: string;
  contentType: string;
}

export interface QueuedRegistro {
  id: string;                   // client UUID == idempotencyKey
  partidaId: string;
  /**
   * Signed-in owner at capture time. Absent on legacy items queued before user
   * scoping; claimUnownedItems gives them to the first user who signs in after
   * the upgrade.
   */
  userId?: string;
  text: string | null;
  category: string | null;
  gpsLat: number | null;
  gpsLng: number | null;
  locationLabel: string | null;     // upserted server-side on sync
  correctionOfId: string | null;    // synced (server) ids only
  replyToId: string | null;
  // ISO with Z (converted from the device clock at capture) or null. Entries
  // queued by older builds hold an offset-less datetime-local value instead;
  // the server reads those as wall time in APP_TIME_ZONE.
  reminderDueAt: string | null;
  clientCapturedAt: string;         // ISO, set at capture
  attachments: QueuedAttachment[];
  // "blocked": session expired (401) — needs the user to log back in; the
  // offline provider retries automatically after the next successful login/app
  // load. "error" stays TERMINAL — a 403 (no project access) or 400 (rejected
  // by the server, e.g. bad reminder) that a retry cannot fix without the user
  // changing something. Old persisted records only ever used "error"; they
  // remain valid values (no migration needed for IndexedDB-stored rows).
  status: "pending" | "syncing" | "blocked" | "error";
  // New failures store a code the UI maps to the user's language. `error` is
  // legacy text only: items queued by older builds, with no errorCode.
  errorCode?: SyncErrorCode;
  error?: string;
  attempts: number;
  nextAttemptAt?: number;          // Epoch ms. Absent on new and legacy items.
}

export const SYNC_ERROR_CODES = [
  "session_expired",
  "forbidden",
  "generic",
  "reminder_invalid",
  "reminder_future",
  "location_too_long",
  "category_invalid",
  "file_type",
  "file_too_big",
  "file_too_many",
  "file_total",
  "file_save",
  "correction_target",
  "reply_target",
  "captured_at",
  "gps_invalid",
] as const;

export type SyncErrorCode = (typeof SYNC_ERROR_CODES)[number];

export function isSyncErrorCode(value: unknown): value is SyncErrorCode {
  return typeof value === "string" && (SYNC_ERROR_CODES as readonly string[]).includes(value);
}

/**
 * True when a queued item belongs to `userId`. Items owned by a different user
 * are hidden and never touched by this user's sync pass. Legacy items without
 * a stored `userId` belong to nobody: on a shared device the app cannot tell
 * who captured them, so they are never synced under whoever signs in next
 * (claimUnownedItems assigns them once, on the next sign-in).
 */
export function belongsToUser(item: Pick<QueuedRegistro, "userId">, userId?: string): boolean {
  if (!item.userId || !userId) return false;
  return item.userId === userId;
}

export interface OfflineQueue {
  enqueue(item: QueuedRegistro): Promise<void>;
  forPartida(partidaId: string): Promise<QueuedRegistro[]>;
  all(): Promise<QueuedRegistro[]>;
  update(id: string, patch: Partial<QueuedRegistro>): Promise<void>;
  remove(id: string): Promise<void>;
  pendingCount(): Promise<number>;
}
