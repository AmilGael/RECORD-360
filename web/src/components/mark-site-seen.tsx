"use client";

import { useEffect, useRef } from "react";

/**
 * Records a site visit only after the route actually mounts in the browser.
 *
 * Kept strictly client-side (never during Server Component render) so Next.js
 * `<Link>` prefetching of `/app/projects/[id]` or `/app/partidas/[id]` from
 * the Activity dashboard or sidebar never marks unvisited sites as seen.
 *
 * Uses a Route Handler (`POST /api/projects/[id]/seen`) instead of a Server
 * Action so firing on layout mount never dispatches onto Next.js's AppRouter
 * `actionQueue` (which would otherwise race with streamed child `redirect()`
 * calls such as legacy tab-query redirects).
 */
export function MarkSiteSeen({ projectId }: { projectId: string }) {
  const recordedForRef = useRef<string | null>(null);

  useEffect(() => {
    if (!projectId || recordedForRef.current === projectId) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    recordedForRef.current = projectId;
    void fetch(`/api/projects/${encodeURIComponent(projectId)}/seen`, {
      method: "POST",
      credentials: "same-origin",
    })
      .then((res) => res.text())
      .catch(() => {
        // Best-effort: never disrupt reading a site if the visit ping fails.
      });
  }, [projectId]);

  return null;
}
