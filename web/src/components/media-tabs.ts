// Shared by the server project page and the client gallery, so it must not
// live in a "use client" module (the server cannot call client functions).
export const MEDIA_TABS = ["fotos", "videos", "documentos", "audio"] as const;
export type MediaTab = (typeof MEDIA_TABS)[number];
export function isMediaTab(v: string): v is MediaTab {
  return (MEDIA_TABS as readonly string[]).includes(v);
}
