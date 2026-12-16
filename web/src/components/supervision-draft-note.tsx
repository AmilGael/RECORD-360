"use client";

import { useEffect, useState } from "react";
import { SupervisionDraftStore } from "@/lib/offline/supervision-queue";
import type { SupervisionDraft } from "@/lib/offline/supervision-types";

let store: SupervisionDraftStore | undefined;
function draftStore() {
  store ??= new SupervisionDraftStore();
  return store;
}

export function SupervisionDraftNote({
  projectId,
  userId,
  labels,
}: {
  projectId: string;
  userId: string;
  labels: { pending: string; errorSignature: string; errorGeneric: string; signatureLink: string };
}) {
  const [drafts, setDrafts] = useState<SupervisionDraft[]>([]);

  useEffect(() => {
    let active = true;
    const load = () => {
      void draftStore().forProject(projectId).then((rows) => {
        if (active) setDrafts(rows.filter((row) => row.userId === userId && row.status !== "draft"));
      });
    };
    load();
    window.addEventListener("raphl:queue-changed", load);
    window.addEventListener("online", load);
    return () => {
      active = false;
      window.removeEventListener("raphl:queue-changed", load);
      window.removeEventListener("online", load);
    };
  }, [projectId, userId]);

  if (drafts.length === 0) return null;
  return (
    <div className="card mb-4">
      {drafts.map((draft) => (
        <p key={draft.id} role="status" className="m-0">
          {draft.errorCode === "signature_missing" ? labels.errorSignature : draft.status === "error" ? labels.errorGeneric : labels.pending}
          {draft.errorCode === "signature_missing" && (
            <>
              {" "}
              <a href="/app/settings#firma">{labels.signatureLink}</a>
            </>
          )}
        </p>
      ))}
    </div>
  );
}
