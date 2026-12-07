"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { AlertCircle, AlertTriangle, CheckCircle, X } from "@/components/icons";

export type ToastVariant = "success" | "error" | "info";

export type ToastOptions = {
  message: string;
  variant?: ToastVariant;
  undoLabel?: string;
  onUndo?: () => void;
  durationMs?: number;
  closeLabel?: string;
};

export type ToastContextValue = {
  toast: (options: ToastOptions) => string;
  dismiss: (id: string) => void;
};

type ToastEntry = {
  id: string;
  message: string;
  variant: ToastVariant;
  undoLabel?: string;
  onUndo?: () => void;
  durationMs: number;
  closeLabel?: string;
  exiting: boolean;
};

const EXIT_MS = 180;
const MAX_TOASTS = 5;
const subscribe = () => () => {};

const fallbackContext: ToastContextValue = {
  toast: () => "",
  dismiss: () => {},
};

const ToastContext = createContext<ToastContextValue>(fallbackContext);

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}

function ToastIcon({ variant }: { variant: ToastVariant }) {
  if (variant === "success") return <CheckCircle size={16} />;
  if (variant === "error") return <AlertTriangle size={16} />;
  return <AlertCircle size={16} />;
}

function ToastItem({
  item,
  defaultCloseLabel,
  onDismiss,
}: {
  item: ToastEntry;
  defaultCloseLabel: string;
  onDismiss: (id: string) => void;
}) {
  const remainingRef = useRef(item.durationMs);
  const startedAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const pausedRef = useRef(false);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const startTimer = useCallback(() => {
    if (item.exiting || item.durationMs <= 0) return;
    clearTimer();
    startedAtRef.current = Date.now();
    timerRef.current = window.setTimeout(() => {
      onDismiss(item.id);
    }, Math.max(remainingRef.current, 0));
  }, [clearTimer, item.durationMs, item.exiting, item.id, onDismiss]);

  useEffect(() => {
    if (item.exiting) {
      clearTimer();
      return;
    }
    if (!pausedRef.current) {
      startTimer();
    }
    return clearTimer;
  }, [clearTimer, item.exiting, startTimer]);

  const pause = () => {
    if (pausedRef.current || item.exiting) return;
    pausedRef.current = true;
    clearTimer();
    const elapsed = Date.now() - startedAtRef.current;
    remainingRef.current = Math.max(remainingRef.current - elapsed, 800);
  };

  const resume = () => {
    if (!pausedRef.current || item.exiting) return;
    pausedRef.current = false;
    startTimer();
  };

  const handleUndo = () => {
    item.onUndo?.();
    onDismiss(item.id);
  };

  return (
    <div
      className={`toast-item is-${item.variant}${item.exiting ? " is-exiting" : ""}`}
      onMouseEnter={pause}
      onMouseLeave={resume}
      onFocus={pause}
      onBlur={resume}
    >
      <span className="toast-icon" aria-hidden="true">
        <ToastIcon variant={item.variant} />
      </span>
      <span className="toast-message">{item.message}</span>
      <div className="toast-actions">
        {item.undoLabel && item.onUndo && (
          <button type="button" className="toast-undo" onClick={handleUndo}>
            {item.undoLabel}
          </button>
        )}
        <button
          type="button"
          className="toast-close"
          aria-label={item.closeLabel ?? defaultCloseLabel}
          onClick={() => onDismiss(item.id)}
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}

export function ToastProvider({
  children,
  closeLabel = "Dismiss",
  regionLabel = "Notifications",
}: {
  children: ReactNode;
  closeLabel?: string;
  regionLabel?: string;
}) {
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const seqRef = useRef(0);
  const exitTimersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    const timers = exitTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const dismiss = useCallback((id: string) => {
    if (exitTimersRef.current.has(id)) return;
    setToasts((prev) => {
      if (!prev.some((t) => t.id === id)) return prev;
      return prev.map((t) => (t.id === id ? { ...t, exiting: true } : t));
    });
    const timer = window.setTimeout(() => {
      exitTimersRef.current.delete(id);
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, EXIT_MS);
    exitTimersRef.current.set(id, timer);
  }, []);

  const toast = useCallback((options: ToastOptions): string => {
    seqRef.current += 1;
    const id = `toast-${seqRef.current}`;
    const entry: ToastEntry = {
      id,
      message: options.message,
      variant: options.variant ?? "info",
      undoLabel: options.undoLabel,
      onUndo: options.onUndo,
      durationMs: options.durationMs ?? (options.onUndo ? 5500 : 4500),
      closeLabel: options.closeLabel,
      exiting: false,
    };
    setToasts((prev) => {
      const next = [...prev, entry];
      return next.length > MAX_TOASTS ? next.slice(next.length - MAX_TOASTS) : next;
    });
    return id;
  }, []);

  const value = useMemo<ToastContextValue>(() => ({ toast, dismiss }), [toast, dismiss]);

  // One live-region mechanism: two always-mounted live containers (polite
  // status, assertive alert), so the first toast is announced and items carry
  // no role of their own.
  const renderItem = (item: ToastEntry) => (
    <ToastItem key={item.id} item={item} defaultCloseLabel={closeLabel} onDismiss={dismiss} />
  );
  const viewport = (
    <div className="toast-viewport" role="region" aria-label={regionLabel}>
      <div className="toast-live" role="status" aria-atomic="false">
        {toasts.filter((item) => item.variant !== "error").map(renderItem)}
      </div>
      <div className="toast-live" role="alert" aria-atomic="false">
        {toasts.filter((item) => item.variant === "error").map(renderItem)}
      </div>
    </div>
  );

  const portalTarget = mounted ? document.getElementById("sheet-root") : null;

  return (
    <ToastContext.Provider value={value}>
      {children}
      {mounted && (portalTarget ? createPortal(viewport, portalTarget) : viewport)}
    </ToastContext.Provider>
  );
}
