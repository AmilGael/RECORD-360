"use client";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type JSX,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { X } from "@/components/icons";
import { createSheetHistory } from "@/lib/ui/sheet-history";
import { focusableIn } from "@/components/ui/focusable";

/**
 * A slide-in side sheet: a panel on the right from 640px up, the whole screen
 * below that. Styles live in `app/app/raphel-app.css` (`.sheet-*`). Nothing
 * here stages or confirms: records are append-only, so closing loses nothing.
 *
 * The phone back gesture works through one pushed history entry per open
 * sheet (see `lib/ui/sheet-history.ts`, which also survives a StrictMode
 * remount and a fast close-then-reopen). `onClose` is read through a ref, so
 * a changing function cannot re-run the effect and pop the entry of a sheet
 * that is still open; callers still pass a stable one (`useCallback`).
 *
 * Rendered through a portal into `#sheet-root`, which the /app layout places
 * inside `.raphel-app` so the scoped tokens apply. Falls back to `document.body`
 * (unthemed) if the root is missing. Returns null until `open` and until
 * mounted on the client, so a server render with `open` true (a `?p=` deep
 * link) never touches `document`.
 */
const subscribe = () => () => {};
const EXIT_MS = 180;

export function Sheet({
  open,
  title,
  subtitle,
  size = "md",
  onClose,
  beforeHistoryPush,
  closeLabel,
  wrapTitle = false,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  size?: "md" | "lg";
  onClose: () => void;
  /** Runs right before pushing a fresh sheet history entry; returning a URL passes it to pushState. */
  beforeHistoryPush?: () => string | URL | void;
  closeLabel: string;
  wrapTitle?: boolean;
  children: ReactNode;
}): JSX.Element | null {
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  const [rendered, setRendered] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const beforeHistoryPushRef = useRef(beforeHistoryPush);
  const trail = useRef<ReturnType<typeof createSheetHistory> | null>(null);
  useEffect(() => {
    onCloseRef.current = onClose;
    beforeHistoryPushRef.current = beforeHistoryPush;
  });

  const activeOpen = open && mounted;
  const shown = mounted && (open || rendered);
  const isClosing = mounted && !open && rendered;

  // Keep the sheet mounted for 180ms after `open` flips false so exit CSS runs.
  useEffect(() => {
    if (!mounted) return;
    if (open) {
      setRendered(true);
      return;
    }
    if (!rendered) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (reduced) {
      setRendered(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setRendered(false);
    }, EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [open, mounted, rendered]);

  useEffect(() => {
    if (!activeOpen) return;
    // An autofocused child is already inside the panel: not the opener.
    const active = document.activeElement;
    const opener =
      active instanceof HTMLElement && !panel.current?.contains(active) ? active : null;
    // The first real control: skips proxies taken out of the tab order.
    const first = content.current
      ? focusableIn(content.current).find((el) => !(el instanceof HTMLInputElement && el.type === "file"))
      : undefined;
    if (!panel.current?.contains(document.activeElement)) {
      (first ?? panel.current?.querySelector<HTMLElement>("button"))?.focus();
    }

    // A control inside that used Escape itself (a picker shutting its list)
    // claims it with preventDefault: that press is not ours.
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        if (document.querySelector("dialog[open], .lightbox-layer, .cmdk-layer, .plano-viewer-overlay")) {
          return;
        }
        onCloseRef.current();
        return;
      }
      if (event.key === "Tab" && panel.current) {
        // If a native modal dialog or lightbox sits above the sheet, do not steal Tab.
        if (document.querySelector("dialog[open], .lightbox-layer, .cmdk-layer")) return;
        const nodes = focusableIn(panel.current);
        if (nodes.length === 0) {
          event.preventDefault();
          return;
        }
        const firstEl = nodes[0];
        const lastEl = nodes[nodes.length - 1];
        if (event.shiftKey) {
          if (document.activeElement === firstEl || !panel.current.contains(document.activeElement)) {
            event.preventDefault();
            lastEl.focus();
          }
        } else if (
          document.activeElement === lastEl ||
          !panel.current.contains(document.activeElement)
        ) {
          event.preventDefault();
          firstEl.focus();
        }
      }
    };
    trail.current ??= createSheetHistory(
      window,
      () => onCloseRef.current(),
      () => beforeHistoryPushRef.current?.(),
    );
    trail.current.push();
    document.addEventListener("keydown", key);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", key);
      document.body.style.overflow = overflow;
      trail.current?.release();
      opener?.focus();
    };
  }, [activeOpen]);

  if (!shown) return null;

  return createPortal(
    <div className={`sheet-layer${isClosing ? " is-closing" : ""}`}>
      <button
        type="button"
        aria-label={closeLabel}
        onClick={onClose}
        tabIndex={-1}
        className="sheet-backdrop"
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`sheet-panel${size === "lg" ? " is-lg" : ""}${isClosing ? " is-closing" : ""}`}
      >
        <header className="sheet-head">
          <div className="sheet-head-text">
            <h2 className={wrapTitle ? "sheet-title sheet-title-wrap" : "sheet-title"}>{title}</h2>
            {subtitle && <p className="sheet-subtitle">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="btn btn-ghost sheet-close">
            <X size={15} />
            <span>{closeLabel}</span>
          </button>
        </header>
        <div ref={content} className="sheet-body">
          {children}
        </div>
      </div>
    </div>,
    document.getElementById("sheet-root") ?? document.body,
  );
}
