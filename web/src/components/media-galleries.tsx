"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { FileText, Mic, Play } from "@/components/icons";
import { MediaLightbox, type LightboxMediaItem } from "@/components/ui/media-lightbox";
import { MEDIA_TABS, type MediaTab } from "@/components/media-tabs";

export type MediaItem = { id: string; url: string; label: string; date: string; kind: "image" | "video" | "pdf" | "audio" | "doc"; thumbUrl?: string };

type T = {
  mediaTitle: string;
  mediaFotos: string;
  mediaVideos: string;
  mediaDocumentos: string;
  mediaAudio: string;
  mediaEmpty: string;
  mediaEmptyHint: string;
  mediaEmptyAction: string;
  older: string;
  newer: string;
  close: string;
  openOriginal: string;
  download: string;
  zoomIn: string;
  zoomOut: string;
};

const TABS = MEDIA_TABS;
export type { MediaTab };

export function MediaGalleries({ projectId, tab, items, page, hasMore, partidasHref, t }: {
  projectId: string;
  tab: MediaTab;
  items: MediaItem[];
  page: number;
  hasMore: boolean;
  /** A partidas workspace: files arrive with an entry, which is written there. */
  partidasHref: string;
  t: T;
}) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const labels: Record<MediaTab, string> = { fotos: t.mediaFotos, videos: t.mediaVideos, documentos: t.mediaDocumentos, audio: t.mediaAudio };
  const href = (mt: MediaTab, p = 1) => `/app/projects/${projectId}?media=${mt}${p > 1 ? `&mpage=${p}` : ""}`;

  const { lightboxItems, indexByKey } = useMemo(() => {
    const list: LightboxMediaItem[] = [];
    const map = new Map<string, number>();
    for (const item of items) {
      if (item.kind === "image" || item.kind === "video") {
        map.set(`${item.kind}-${item.id}`, list.length);
        list.push({
          url: item.url,
          kind: item.kind,
          name: item.label,
          caption: `${item.label} · ${item.date}`,
        });
      }
    }
    return { lightboxItems: list, indexByKey: map };
  }, [items]);

  return (
    <section className="mt-6">
      <div className="kicker mb-2.5">{t.mediaTitle}</div>
      <div className="tabs mb-3">
        {TABS.map((mt) => (
          <Link key={mt} href={href(mt)} className={`tab ${tab === mt ? "is-on" : ""}`}>{labels[mt]}</Link>
        ))}
      </div>
      {items.length === 0 ? (
        <EmptyState
          title={t.mediaEmpty}
          hint={t.mediaEmptyHint}
          action={{ href: partidasHref, label: t.mediaEmptyAction }}
        />
      ) : (
        <>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(136px,1fr))] gap-3">
            {items.map((m) => {
              const key = `${m.kind}-${m.id}`;
              const lbIdx = indexByKey.get(key);
              if (lbIdx !== undefined) {
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setLightboxIndex(lbIdx)}
                    className="group text-left bg-transparent border-0 p-0 cursor-pointer min-w-0"
                  >
                    <div className="record-media-tile aspect-square w-full">
                      {m.kind === "image" ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={m.url} alt={m.label} loading="lazy" />
                      ) : (
                        <>
                          <video src={m.url} preload="metadata" muted playsInline className="w-full h-full object-cover block bg-black" />
                          <span className="record-video-badge" aria-hidden="true">
                            <Play size={22} />
                          </span>
                        </>
                      )}
                    </div>
                    <div className="mono text-steel text-xs mt-1.5 truncate">
                      {m.label} · {m.date}
                    </div>
                  </button>
                );
              }
              return (
                <a
                  key={key}
                  href={m.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="no-underline text-inherit block min-w-0"
                >
                  {m.thumbUrl ? (
                    <div className="record-media-tile aspect-square w-full">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={m.thumbUrl} alt={m.label} loading="lazy" className="object-contain bg-[var(--paper-3)]" />
                    </div>
                  ) : (
                    <div className="card aspect-square grid place-items-center p-2 text-steel">
                      {m.kind === "audio" ? <Mic size={22} /> : <FileText size={22} />}
                    </div>
                  )}
                  <div className="mono text-steel text-xs mt-1.5 truncate">
                    {m.label} · {m.date}
                  </div>
                </a>
              );
            })}
          </div>
          {(page > 1 || hasMore) && (
            <div className="notif-pager">
              {page > 1 ? (
                <Link href={href(tab, page - 1)} className="btn btn-ghost btn-sm">{t.newer}</Link>
              ) : (
                <span className="notif-pager-spacer" />
              )}
              {hasMore ? (
                <Link href={href(tab, page + 1)} className="btn btn-ghost btn-sm">{t.older}</Link>
              ) : (
                <span className="notif-pager-spacer" />
              )}
            </div>
          )}
        </>
      )}
      <MediaLightbox
        items={lightboxItems}
        index={lightboxIndex}
        onClose={() => setLightboxIndex(null)}
        onIndexChange={setLightboxIndex}
        closeLabel={t.close}
        prevLabel={t.newer}
        nextLabel={t.older}
        openLabel={t.openOriginal}
        downloadLabel={t.download}
        zoomInLabel={t.zoomIn}
        zoomOutLabel={t.zoomOut}
      />
    </section>
  );
}
