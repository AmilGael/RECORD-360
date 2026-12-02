"use client";
import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { ArrowLeft } from "@/components/icons";
import { stepZoom } from "@/lib/planos/zoom";

type T = {
  back: string;
  zoomIn: string;
  zoomOut: string;
  viewerLoading: string;
  viewerError: string;
};

const MAX_PAGES = 30;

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
  const hostRef = useRef<HTMLDivElement>(null);
  const pdfRef = useRef<PDFDocumentProxy | null>(null);
  const [zoom, setZoom] = useState(1);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(isPdf ? "loading" : "ready");

  useEffect(() => {
    if (!isPdf) return;
    let cancelled = false;
    let taskDestroy = () => {};
    setStatus("loading");
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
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
        if (cancelled) {
          void task.destroy();
          return;
        }
        pdfRef.current = pdf;
        setStatus("ready");
      } catch {
        if (!cancelled) setStatus("error");
      }
    })();
    return () => {
      cancelled = true;
      taskDestroy();
      pdfRef.current = null;
    };
  }, [isPdf, url]);

  useEffect(() => {
    const pdf = pdfRef.current;
    const host = hostRef.current;
    if (!isPdf || status !== "ready" || !pdf || !host) return;
    let cancelled = false;
    host.replaceChildren();
    (async () => {
      try {
        const pages = Math.min(pdf.numPages, MAX_PAGES);
        for (let i = 1; i <= pages; i++) {
          if (cancelled) return;
          const page = await pdf.getPage(i);
          const viewport = page.getViewport({ scale: zoom });
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(viewport.width));
          canvas.height = Math.max(1, Math.round(viewport.height));
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("canvas");
          await page.render({ canvasContext: ctx, viewport, canvas } as Parameters<typeof page.render>[0]).promise;
          if (cancelled) return;
          host.appendChild(canvas);
        }
      } catch {
        if (!cancelled) setStatus("error");
      }
    })();
    return () => { cancelled = true; };
  }, [isPdf, status, zoom]);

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
      {isPdf ? (
        <div ref={hostRef} className="plano-viewer-pages" />
      ) : fileType === "IMAGE" ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={name} className="plano-viewer-image" style={{ width: `${Math.round(zoom * 100)}%` }} />
      ) : status !== "error" ? (
        <p className="text-steel">{t.viewerError}</p>
      ) : null}
    </section>
  );
}
