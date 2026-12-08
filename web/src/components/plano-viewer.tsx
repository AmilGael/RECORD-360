"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { AlertTriangle, ArrowLeft, ExternalLink, RotateCw, ZoomIn, ZoomOut } from "@/components/icons";
import { shownPageCount, startPageRender } from "@/lib/planos/render";
import { stepZoom } from "@/lib/planos/zoom";
import { focusableIn } from "@/components/ui/focusable";

type T = {
  back: string;
  zoomIn: string;
  zoomOut: string;
  viewerLoading: string;
  viewerError: string;
  viewerTruncated: string;
  fitWidth?: string;
  pageOf?: string;
  openOriginal?: string;
  zoomHint?: string;
  retry?: string;
};

const subscribe = () => () => {};

/**
 * One sheet of the set. It keeps its place in the scroll at all times and
 * holds a canvas only while it is on or near the screen, so a long set costs
 * the memory of a few pages.
 */
function PdfPage({
  pdf,
  number,
  cssWidth,
  ratio,
  root,
  onError,
  onVisible,
}: {
  pdf: PDFDocumentProxy;
  number: number;
  cssWidth: number;
  /** Height over width of page 1, used until this page is first drawn. */
  ratio: number;
  root: HTMLDivElement;
  onError: () => void;
  onVisible: (page: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [ownRatio, setOwnRatio] = useState(ratio);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const renderObserver = new IntersectionObserver(
      (entries) => setNear(entries[entries.length - 1].isIntersecting),
      { root, rootMargin: "50% 0px" },
    );
    const activeObserver = new IntersectionObserver(
      (entries) => {
        if (entries[entries.length - 1]?.isIntersecting) onVisible(number);
      },
      { root, threshold: 0.45 },
    );
    renderObserver.observe(node);
    activeObserver.observe(node);
    return () => {
      renderObserver.disconnect();
      activeObserver.disconnect();
    };
  }, [root, number, onVisible]);

  useEffect(() => {
    const node = ref.current;
    if (!node || !near) return;
    return startPageRender({
      pdf,
      number,
      cssWidth,
      pixelRatio: window.devicePixelRatio || 1,
      createCanvas: () => document.createElement("canvas"),
      onDone: (canvas, size) => {
        setOwnRatio(size.cssHeight / size.cssWidth);
        node.replaceChildren(canvas);
      },
      onError,
    });
  }, [pdf, number, cssWidth, near, onError]);

  return (
    <div
      ref={ref}
      data-page={number}
      className="plano-page"
      style={{ width: cssWidth, height: cssWidth * ownRatio }}
    />
  );
}

export function PlanoViewer({
  url,
  name,
  fileType,
  onClose,
  t,
}: {
  url: string;
  name: string;
  fileType: string;
  onClose: () => void;
  t: T;
}) {
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  const isPdf = fileType === "PDF";
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [hostWidth, setHostWidth] = useState(0);
  const [doc, setDoc] = useState<{ pdf: PDFDocumentProxy; ratio: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [currentPage, setCurrentPage] = useState(1);
  const [failed, setFailed] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const overlayRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  const fail = useCallback(() => setFailed(true), []);
  const handlePageVisible = useCallback((page: number) => setCurrentPage(page), []);
  const status = failed || (!isPdf && fileType !== "IMAGE") ? "error" : isPdf && !doc ? "loading" : "ready";

  // Escape closes the studio overlay; lock body scroll so underlying gallery
  // preserves its exact scroll position when returning.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeBtnRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (event: KeyboardEvent) => {
      // Yield Escape and Tab if CommandPalette sits above the viewer.
      if (document.querySelector(".cmdk-layer")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key === "Tab" && overlayRef.current) {
        const nodes = focusableIn(overlayRef.current);
        if (nodes.length === 0) return;
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (event.shiftKey) {
          if (document.activeElement === first || !overlayRef.current.contains(document.activeElement)) {
            event.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !overlayRef.current.contains(document.activeElement)) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = prevOverflow;
      opener?.focus();
    };
  }, []);

  // 100% is the sheet fitted to the viewer's width.
  useEffect(() => {
    if (!host) return;
    const measure = () => {
      const inner = Math.max(0, host.clientWidth - 40);
      setHostWidth(inner || host.clientWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    return () => observer.disconnect();
  }, [host]);

  useEffect(() => {
    if (!isPdf) return;
    let cancelled = false;
    let taskDestroy = () => {};
    setDoc(null);
    setFailed(false);
    setCurrentPage(1);
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        if (cancelled) return;
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
          import.meta.url,
        ).toString();
        // The media route does not advertise range requests. Fetch the file
        // whole. Eval stays off: the production CSP does not allow it.
        const task = pdfjs.getDocument({
          url,
          isEvalSupported: false,
          disableRange: true,
          disableStream: true,
          withCredentials: true,
        });
        taskDestroy = () => { void task.destroy(); };
        const pdf = await task.promise;
        const first = (await pdf.getPage(1)).getViewport({ scale: 1 });
        if (!cancelled) setDoc({ pdf, ratio: first.height / first.width });
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      taskDestroy();
    };
  }, [isPdf, url, retryKey]);

  const handleRetry = () => {
    setFailed(false);
    setRetryKey((k) => k + 1);
  };

  const cssWidth = Math.round(hostWidth * zoom);
  const total = doc?.pdf.numPages ?? 0;
  const shown = shownPageCount(total);
  const pageCounter =
    isPdf && shown > 0
      ? (t.pageOf ?? "Página {current} de {total}")
          .replace("{current}", String(Math.min(currentPage, shown)))
          .replace("{total}", String(shown))
      : null;

  const content = (
    <div
      ref={overlayRef}
      className="plano-viewer-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={name}
    >
      <section className="plano-viewer" aria-label={name}>
        <header className="plano-viewer-bar">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button ref={closeBtnRef} type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
              <ArrowLeft size={14} />
              <span>{t.back}</span>
            </button>
            <h2 className="plano-viewer-name">{name}</h2>
            {pageCounter && <span className="page-count-pill">{pageCounter}</span>}
          </div>

          <div className="plano-viewer-zoom">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setZoom(1)}
              aria-pressed={zoom === 1}
            >
              {t.fitWidth ?? "Fit"}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setZoom((z) => stepZoom(z, "out"))}
              disabled={zoom <= 0.5}
              aria-label={t.zoomOut}
              title={t.zoomOut}
            >
              <ZoomOut size={15} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm mono tabular"
              onClick={() => setZoom(1)}
              title={t.fitWidth ?? "100%"}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setZoom((z) => stepZoom(z, "in"))}
              disabled={zoom >= 3}
              aria-label={t.zoomIn}
              title={t.zoomIn}
            >
              <ZoomIn size={15} />
            </button>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-ghost btn-sm no-underline"
            >
              <ExternalLink size={14} />
              <span>{t.openOriginal ?? "Abrir original"}</span>
            </a>
          </div>
        </header>

        {status === "loading" && (
          <div role="status" className="flex items-center gap-2 px-5 py-3 text-sm text-[var(--steel)] bg-[var(--paper-2)] border-b border-[var(--line)]">
            <span className="spinner" aria-hidden="true" />
            {t.viewerLoading}
          </div>
        )}

        {status !== "error" && shown < total && (
          <p role="status" className="m-0 px-5 py-2 text-xs font-mono text-[var(--steel)] bg-[var(--paper-2)] border-b border-[var(--line)]">
            {t.viewerTruncated.replace("{shown}", String(shown)).replace("{total}", String(total))}
          </p>
        )}

        {status === "error" ? (
          <div className="flex-1 grid place-items-center p-8 bg-[var(--paper-3)]">
            <div role="alert" className="empty-state max-w-md bg-[var(--paper-2)]">
              <div className="empty-state-icon" aria-hidden="true">
                <AlertTriangle size={20} />
              </div>
              <p className="empty-state-title">{t.viewerError}</p>
              <div className="empty-state-action flex flex-wrap gap-2">
                <button type="button" className="btn btn-accent btn-sm" onClick={handleRetry}>
                  <RotateCw size={14} />
                  <span>{t.retry ?? "Reintentar"}</span>
                </button>
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-ghost btn-sm no-underline"
                >
                  <ExternalLink size={14} />
                  <span>{t.openOriginal ?? "Abrir original"}</span>
                </a>
              </div>
            </div>
          </div>
        ) : (
          <div ref={setHost} className="plano-viewer-pages">
            {isPdf ? (
              host &&
              doc &&
              cssWidth > 0 &&
              Array.from({ length: shown }, (_, i) => (
                <PdfPage
                  key={`${retryKey}-${i + 1}`}
                  pdf={doc.pdf}
                  number={i + 1}
                  cssWidth={cssWidth}
                  ratio={doc.ratio}
                  root={host}
                  onError={fail}
                  onVisible={handlePageVisible}
                />
              ))
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={retryKey}
                src={url}
                alt={name}
                className="plano-viewer-image"
                style={{ width: `${Math.round(zoom * 100)}%` }}
                onError={fail}
              />
            )}
          </div>
        )}

        {t.zoomHint && (
          <footer className="px-5 py-2 text-xs font-mono text-[var(--steel)] bg-[var(--paper-2)] border-t border-[var(--line)]">
            {t.zoomHint}
          </footer>
        )}
      </section>
    </div>
  );

  if (!mounted) return content;
  return createPortal(content, document.getElementById("sheet-root") ?? document.body);
}
