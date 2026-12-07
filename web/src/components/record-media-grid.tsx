"use client";
import { useState } from "react";
import { Play } from "@/components/icons";
import { MediaLightbox, type LightboxMediaItem } from "@/components/ui/media-lightbox";

export type RecordMediaLabels = {
  /** Tile name, read as "{tile} 2 / 5". */
  tile: string;
  close: string;
  prev: string;
  next: string;
  open: string;
  download: string;
  zoomIn: string;
  zoomOut: string;
};

/**
 * The client island of a record card: the photo/video tiles and the lightbox
 * they open. Props are plain strings so the server card can render it.
 */
export function RecordMediaGrid({
  items,
  caption,
  labels,
}: {
  items: { id: string; url: string; kind: "image" | "video" }[];
  caption?: string;
  labels: RecordMediaLabels;
}) {
  const [index, setIndex] = useState<number | null>(null);
  const lightboxItems: LightboxMediaItem[] = items.map((a) => ({ url: a.url, kind: a.kind, caption }));

  return (
    <>
      <div className="record-media-grid">
        {items.map((a, idx) => (
          <button
            key={a.id}
            type="button"
            className="record-media-tile"
            onClick={() => setIndex(idx)}
            aria-label={`${labels.tile} ${idx + 1} / ${items.length}`}
          >
            {a.kind === "video" ? (
              <>
                <video src={a.url} preload="metadata" muted playsInline className="w-full h-full object-cover block bg-black" />
                <span className="record-video-badge" aria-hidden="true">
                  <Play size={22} />
                </span>
              </>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={a.url} alt="" loading="lazy" />
            )}
          </button>
        ))}
      </div>
      <MediaLightbox
        items={lightboxItems}
        index={index}
        onClose={() => setIndex(null)}
        onIndexChange={setIndex}
        closeLabel={labels.close}
        prevLabel={labels.prev}
        nextLabel={labels.next}
        openLabel={labels.open}
        downloadLabel={labels.download}
        zoomInLabel={labels.zoomIn}
        zoomOutLabel={labels.zoomOut}
      />
    </>
  );
}
