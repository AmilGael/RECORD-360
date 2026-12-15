export interface Storage {
  put(file: { buffer: Buffer; filename: string; contentType: string }): Promise<{ url: string; key: string }>;
  get(key: string): Promise<NodeJS.ReadableStream>;
  /** Read an inclusive byte range `[start, end]` from a stored object. */
  getRange?(key: string, start: number, end: number): Promise<Buffer>;
  /** Return a stored object's byte size if available, or null when missing. */
  stat?(key: string): Promise<{ size: number } | null>;
  /** Best-effort delete of a stored object (cleanup on rollback/rejection). */
  remove?(key: string): Promise<void>;
  /** Presign a browser PUT directly to the backing store, bypassing the server
   *  (and its platform body-size ceiling). Optional: local-disk storage can't
   *  presign, and callers fall back to the server-action upload path. */
  presignPut?(opts: { contentType: string; size: number }): Promise<{ url: string; key: string }>;
  /** Presign a PUT for a key this app already minted. */
  presignPutAt?(key: string, opts: { contentType: string; size: number }): Promise<{ url: string; key: string }>;
  /** Write bytes to a key this app already minted (local upload route). */
  putAt?(key: string, file: { buffer: Buffer; contentType: string }): Promise<void>;
}
