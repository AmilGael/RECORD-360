"use client";

import { useEffect, useState } from "react";
import { CheckCircle, RotateCw } from "@/components/icons";

export function OfflineRetry({
  retryLabel,
  backToAppLabel,
  onlineRestoredLabel,
}: {
  retryLabel: string;
  backToAppLabel: string;
  onlineRestoredLabel: string;
}) {
  const [online, setOnline] = useState(false);

  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  return (
    <div className="auth-form">
      {online && (
        <div role="status" className="auth-alert is-success">
          <CheckCircle size={16} />
          <span>{onlineRestoredLabel}</span>
        </div>
      )}
      {/* Plain navigation anchor with empty href reloads the current URL even when JS chunks are unavailable offline. */}
      <a
        href=""
        className="btn btn-accent btn-full"
        onClick={(e) => {
          e.preventDefault();
          window.location.reload();
        }}
      >
        <RotateCw size={15} />
        <span>{retryLabel}</span>
      </a>
      <a href="/app" className="btn btn-ghost btn-full">
        {backToAppLabel}
      </a>
    </div>
  );
}
