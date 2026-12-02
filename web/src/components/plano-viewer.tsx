"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { ArrowLeft } from "@/components/icons";
import { shownPageCount, startPageRender } from "@/lib/planos/render";
import { stepZoom } from "@/lib/planos/zoom";

type T = {
  back: string;
  zoomIn: string;
  zoomOut: string;
  viewerLoading: string;
  viewerError: string;
  viewerTruncated: string;
};

/**
 * One sheet of the set. It keeps its place in the scroll at all times and
 * holds a canvas only while it is on or near the screen, so a long set costs
 * the memory of a few pages.
 */
function PdfPage({ pdf, number, cssWidth, ratio, root, onError }: {
  pdf: PDFDocumentProxy;
  number: number;
  cssWidth: number;
  /** Height over width of page 1, used until this page is first drawn. */
  ratio: number;
  root: HTMLDivElement;
  onError: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [ownRatio, setOwnRatio] = useState(ratio);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => setNear(entries[entries.length - 1].isIntersecting),
      { root, rootMargin: "50% 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [root]);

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

  return <div ref={ref} data-page={number} className="plano-page" style={{ width: cssWidth, height: cssWidth * ownRatio }} />;
}

export function PlanoViewer({
  url, name, fileType, onClose, t,
}: {
  url: string;
  name: string;
  fileType: string;
  onClose: () => void;
  t: T;
}) {
  const isPdf = fileType === "PDF";
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [hostWidth, setHostWidth] = useState(0);
  const [doc, setDoc] = useState<{ pdf: PDFDocumentProxy; ratio: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [failed, setFailed] = useState(false);
  const fail = useCallback(() => setFailed(true), []);
  const status = failed || (!isPdf && fileType !== "IMAGE") ? "error" : isPdf && !doc ? "loading" : "ready";

  // 100% is the sheet fitted to the viewer's width.
  useEffect(() => {
    if (!host) return;
    const measure = () => setHostWidth(host.clientWidth);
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
  }, [isPdf, url]);

  const cssWidth = Math.round(hostWidth * zoom);
  const total = doc?.pdf.numPages ?? 0;
  const shown = shownPageCount(total);

  return (
    <section className="plano-viewer" aria-label={name}>
      <div className="plano-viewer-bar">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          <ArrowLeft size={14} /> {t.back}
        </button>
        <h2 className="plano-viewer-name">{name}</h2>
        <div className="plano-viewer-zoom">
          <button type="button" className="btn btn-ghost" onClick={() => setZoom((z) => stepZoom(z, "out"))} disabled={zoom <= 0.5}>
            {t.zoomOut}
          </button>
          <span className="mono">{Math.round(zoom * 100)}%</span>
          <button type="button" className="btn btn-ghost" onClick={() => setZoom((z) => stepZoom(z, "in"))} disabled={zoom >= 3}>
            {t.zoomIn}
          </button>
        </div>
      </div>
      {status === "loading" && <p className="text-steel">{t.viewerLoading}</p>}
      {status === "error" && <p role="alert" className="text-steel">{t.viewerError}</p>}
      {status !== "error" && shown < total && (
        <p role="status" className="text-steel">
          {t.viewerTruncated.replace("{shown}", String(shown)).replace("{total}", String(total))}
        </p>
      )}
      {status !== "error" && (
        <div ref={setHost} className="plano-viewer-pages">
          {isPdf ? (
            host && doc && cssWidth > 0 && Array.from({ length: shown }, (_, i) => (
              <PdfPage key={i + 1} pdf={doc.pdf} number={i + 1} cssWidth={cssWidth} ratio={doc.ratio} root={host} onError={fail} />
            ))
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt={name} className="plano-viewer-image" style={{ width: `${Math.round(zoom * 100)}%` }} onError={fail} />
          )}
        </div>
      )}
    </section>
  );
}
