"use client";
import { useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useToast } from "@/components/ui/toast";

const OBJECT_URL_REVOKE_MS = 60_000;

/** The name the server gave the file in Content-Disposition, or a safe fallback. */
export function filenameFrom(header: string | null, fallback = "document.pdf"): string {
  if (!header) return fallback;
  const star = /(?:^|;)\s*filename\*\s*=\s*utf-8'[^']*'([^;\r\n]+)/i.exec(header);
  if (star) {
    try {
      const decoded = decodeURIComponent(star[1].trim()).trim();
      if (decoded) return decoded;
    } catch {
      // Malformed percent-encoding; fall through to plain filename or fallback.
    }
  }
  const quoted = /(?:^|;)\s*filename\s*=\s*"((?:\\.|[^"\\\r\n])*)"/i.exec(header);
  if (quoted) {
    const name = quoted[1].replace(/\\(.)/g, "$1").trim();
    if (name) return name;
  }
  const unquoted = /(?:^|;)\s*filename\s*=\s*([^;\s"\r\n][^;\r\n]*)/i.exec(header);
  if (unquoted) {
    const name = unquoted[1].trim();
    if (name) return name;
  }
  return fallback;
}

/** Platforms where synthetic blob downloads are unreliable (iOS, standalone PWAs). */
export function shouldUseNativeDownload(
  nav: { userAgent: string; platform: string; maxTouchPoints: number } | undefined =
    typeof navigator === "undefined" ? undefined : navigator,
  matchMedia: ((query: string) => { matches: boolean }) | undefined =
    typeof window === "undefined" || typeof window.matchMedia !== "function"
      ? undefined
      : (query) => window.matchMedia(query),
): boolean {
  if (!nav) return true;
  if (/iP(hone|ad|od)/.test(nav.userAgent)) return true;
  if (nav.platform === "MacIntel" && nav.maxTouchPoints > 1) return true;
  if (matchMedia?.("(display-mode: standalone)").matches) return true;
  return false;
}

/**
 * A download link for files the server builds on request (PDF reports). A
 * plain <a download> gives no feedback while the server works, so this one
 * fetches the file itself and shows the loading circle (aria-busy) until the
 * file is ready. Errors stay on the page as a toast; only an HTML response
 * (e.g. a sign-in redirect) navigates away, and iOS / standalone webviews fall
 * back to the native <a download> link.
 */
export function DownloadLink({
  href,
  errorMessage,
  fallbackName = "document.pdf",
  className,
  children,
}: {
  href: string;
  errorMessage: string;
  fallbackName?: string;
  className?: string;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const { toast } = useToast();

  async function onClick(e: MouseEvent<HTMLAnchorElement>) {
    // Leave modified clicks (new tab, save as) to the browser.
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    // Let iOS and standalone webviews handle <a download> natively.
    if (shouldUseNativeDownload()) return;
    e.preventDefault();
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const res = await fetch(href, { credentials: "same-origin" });
      const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
      const mediaType = contentType.split(";")[0]?.trim() ?? "";

      if (!res.ok) {
        let message = errorMessage;
        if (mediaType === "text/plain") {
          const body = (await res.text()).trim();
          if (body) message = body;
        }
        toast({ message, variant: "error" });
        return;
      }

      if (mediaType === "text/html") {
        window.location.assign(res.redirected && res.url ? res.url : href);
        return;
      }

      if (mediaType !== "application/pdf") {
        toast({ message: errorMessage, variant: "error" });
        return;
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filenameFrom(res.headers.get("content-disposition"), fallbackName);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), OBJECT_URL_REVOKE_MS);
    } catch {
      toast({ message: errorMessage, variant: "error" });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <a href={href} download className={className} aria-busy={busy} onClick={onClick}>
      {children}
    </a>
  );
}
