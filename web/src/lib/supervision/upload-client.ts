/** PUT one photo to whatever URL the grant returned. R2 and the local driver share this. */
export async function putPhoto(url: string, body: Blob, fetchFn: typeof fetch = fetch): Promise<void> {
  const response = await fetchFn(url, {
    method: "PUT",
    headers: { "content-type": "image/jpeg" },
    body,
  });
  if (!response.ok) throw new Error("upload");
}

export async function mapPool<T>(items: T[], limit: number, run: (item: T) => Promise<void>): Promise<void> {
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = items[index];
      index += 1;
      await run(current);
    }
  });
  await Promise.all(workers);
}
