import { storage } from "@/lib/storage";

/**
 * Best-effort delete of an object the database no longer points at (a replaced
 * cover, photo, firma or seal, or a purged project's cover). Call it only after
 * the DB change commits. Failures are logged, never thrown: an orphaned object
 * is preferable to failing an update that already succeeded.
 */
export async function removeReplacedObject(key: string | null | undefined, context: string): Promise<void> {
  if (!key) return;
  try {
    await storage.remove(key);
  } catch (err) {
    console.error(`[${context}] could not remove replaced object ${key}`, err);
  }
}
