"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type JSX,
} from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ChevronRight,
  Download,
  ExternalLink,
  X,
  ZoomIn,
  ZoomOut,
} from "@/components/icons";
import { focusableIn } from "@/components/ui/focusable";

export type LightboxMediaItem = {
  url: string;
  kind: "image" | "video";
  name?: string;
  caption?: string;
};

export type MediaLightboxProps = {
  items: LightboxMediaItem[];
  index: number | null;
  onClose: () => void;
  onIndexChange?: (index: number) => void;
  /** Every label is required: callers pass dictionary copy, never a default. */
  closeLabel: string;
  prevLabel: string;
  nextLabel: string;
  downloadLabel: string;
  openLabel: string;
  zoomInLabel: string;
  zoomOutLabel: string;
};

const subscribe = () => () => {};

export function MediaLightbox({
  items,
  index,
  onClose,
  onIndexChange,
  closeLabel,
  prevLabel,
  nextLabel,
  downloadLabel,
  openLabel,
  zoomInLabel,
  zoomOutLabel,
}: MediaLightboxProps): JSX.Element | null {
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  const [localIndex, setLocalIndex] = useState(0);
  const [zoomed, setZoomed] = useState(false);

  const layerRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const onIndexChangeRef = useRef(onIndexChange);
  const activeIndexRef = useRef(0);
  const itemsLengthRef = useRef(items.length);

  const isOpen = mounted && index !== null && items.length > 0;
  const activeIndex = isOpen
    ? Math.max(0, Math.min(onIndexChange ? index : localIndex, items.length - 1))
    : 0;

  useEffect(() => {
    onCloseRef.current = onClose;
    onIndexChangeRef.current = onIndexChange;
    activeIndexRef.current = activeIndex;
    itemsLengthRef.current = items.length;
  });

  useEffect(() => {
    if (index !== null) {
      setLocalIndex(index);
      setZoomed(false);
    }
  }, [index]);

  const setIndex = useCallback(
    (next: number) => {
      const wrapped = ((next % items.length) + items.length) % items.length;
      setZoomed(false);
      if (onIndexChangeRef.current) {
        onIndexChangeRef.current(wrapped);
      } else {
        setLocalIndex(wrapped);
      }
    },
    [items.length],
  );

  const goPrev = useCallback(() => {
    if (items.length <= 1) return;
    setIndex(activeIndex - 1);
  }, [activeIndex, items.length, setIndex]);

  const goNext = useCallback(() => {
    if (items.length <= 1) return;
    setIndex(activeIndex + 1);
  }, [activeIndex, items.length, setIndex]);

  useEffect(() => {
    if (!isOpen) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeBtnRef.current?.focus();

    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (event: KeyboardEvent) => {
      // Yield Escape and navigation if CommandPalette is layered on top.
      if (document.querySelector(".cmdk-layer")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      // A focused video keeps its own arrow keys (seek), not slide changes.
      const onVideo = event.target instanceof HTMLVideoElement;
      if (event.key === "ArrowLeft" && itemsLengthRef.current > 1 && !onVideo) {
        event.preventDefault();
        setIndex(activeIndexRef.current - 1);
        return;
      }
      if (event.key === "ArrowRight" && itemsLengthRef.current > 1 && !onVideo) {
        event.preventDefault();
        setIndex(activeIndexRef.current + 1);
        return;
      }
      if (event.key === "Tab" && layerRef.current) {
        const nodes = focusableIn(layerRef.current);
        if (nodes.length === 0) return;
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (event.shiftKey) {
          if (document.activeElement === first || !layerRef.current.contains(document.activeElement)) {
            event.preventDefault();
            last.focus();
          }
        } else if (
          document.activeElement === last ||
          !layerRef.current.contains(document.activeElement)
        ) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = overflow;
      opener?.focus();
    };
  }, [isOpen, setIndex]);

  if (!isOpen) return null;

  const current = items[activeIndex];
  if (!current) return null;

  const captionText = current.caption ?? current.name;

  return createPortal(
    <div
      ref={layerRef}
      role="dialog"
      aria-modal="true"
      aria-label={captionText ?? `${activeIndex + 1} / ${items.length}`}
      className="lightbox-layer"
    >
      <div className="lightbox-backdrop" onClick={onClose} aria-hidden="true" />
      <header className="lightbox-bar">
        <span className="lightbox-counter">
          {activeIndex + 1} / {items.length}
        </span>
        <div className="lightbox-actions">
          {current.kind === "image" && (
            <button
              type="button"
              className="btn lightbox-btn"
              aria-label={zoomed ? zoomOutLabel : zoomInLabel}
              onClick={() => setZoomed((z) => !z)}
            >
              {zoomed ? <ZoomOut size={16} /> : <ZoomIn size={16} />}
              <span>{zoomed ? "1x" : "2x"}</span>
            </button>
          )}
          <a
            href={current.url}
            download={current.name || true}
            className="btn lightbox-btn"
            aria-label={downloadLabel}
          >
            <Download size={16} />
          </a>
          <a
            href={current.url}
            target="_blank"
            rel="noopener noreferrer"
            className="btn lightbox-btn"
            aria-label={openLabel}
          >
            <ExternalLink size={16} />
          </a>
          <button
            ref={closeBtnRef}
            type="button"
            className="btn lightbox-btn"
            aria-label={closeLabel}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>
      </header>

      <div
        className="lightbox-stage"
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        {items.length > 1 && (
          <button
            type="button"
            className="lightbox-nav is-prev"
            aria-label={prevLabel}
            onClick={goPrev}
          >
            <ArrowLeft size={20} />
          </button>
        )}

        {current.kind === "video" ? (
          <video
            key={current.url}
            src={current.url}
            controls
            autoPlay
            playsInline
            className="lightbox-video"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={current.url}
            src={current.url}
            alt={captionText ?? ""}
            className={`lightbox-img${zoomed ? " is-zoomed" : ""}`}
            onClick={() => setZoomed((z) => !z)}
          />
        )}

        {items.length > 1 && (
          <button
            type="button"
            className="lightbox-nav is-next"
            aria-label={nextLabel}
            onClick={goNext}
          >
            <ChevronRight size={20} />
          </button>
        )}
      </div>

      {captionText && <div className="lightbox-caption">{captionText}</div>}
    </div>,
    document.getElementById("sheet-root") ?? document.body,
  );
}
