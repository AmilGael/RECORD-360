"use client";

import { useEffect, useRef } from "react";
import { recordSiteVisit } from "@/app/actions/activity";

/**
 * Records a site visit only after the route actually mounts in the browser.
 *
 * Kept strictly client-side (never during Server Component render) so Next.js
 * `<Link>` prefetching of `/app/projects/[id]` or `/app/partidas/[id]` from
 * the Activity dashboard or sidebar never marks unvisited sites as seen.
 */
export function MarkSiteSeen({ projectId }: { projectId: string }) {
  const recordedForRef = useRef<string | null>(null);

  useEffect(() => {
    if (!projectId || recordedForRef.current === projectId) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    recordedForRef.current = projectId;
    void recordSiteVisit(projectId).catch(() => {
      // Best-effort: never disrupt reading a site if the visit ping fails.
    });
  }, [projectId]);

  return null;
}
