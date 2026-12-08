"use client";
import { useState, type MouseEvent, type ReactNode } from "react";

/** The name the server gave the file in Content-Disposition, if any. */
function filenameFrom(header: string | null): string | null {
  if (!header) return null;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (star) return decodeURIComponent(star[1]);
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain ? plain[1] : null;
}

/**
 * A download link for files the server builds on request (PDF reports). A
 * plain <a download> gives no feedback while the server works, so this one
 * fetches the file itself and shows the loading circle (aria-busy) until the
 * file is ready. If anything goes wrong, it falls back to ordinary navigation
 * so the server's own response (an error page or a sign-in redirect) is shown.
 */
export function DownloadLink({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);

  async function onClick(e: MouseEvent<HTMLAnchorElement>) {
    // Leave modified clicks (new tab, save as) to the browser.
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(href, { credentials: "same-origin" });
      const type = res.headers.get("content-type") ?? "";
      if (!res.ok || type.includes("text/html")) {
        window.location.assign(href);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filenameFrom(res.headers.get("content-disposition")) ?? "";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      window.location.assign(href);
    } finally {
      setBusy(false);
    }
  }

  return (
    <a href={href} download className={className} aria-busy={busy} onClick={onClick}>
      {children}
    </a>
  );
}
