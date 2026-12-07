"use client";
import { useCallback, useState, type ReactNode } from "react";
import { Plus } from "@/components/icons";
import { PlanosGrid, type PlanoCard, type PlanosGridT } from "@/components/planos-grid";
import { PlanosUpload } from "@/components/planos-upload";
import { Sheet } from "@/components/sheet";

export type PlanosUploadConfig = {
  projectId: string;
  closeLabel: string;
  t: {
    upload: string;
    file: string;
    choose: string;
    fileRequired: string;
    title: string;
    error: string;
    hint?: string;
    success?: string;
  };
};

/**
 * Keeps the gallery mounted underneath while `PlanoViewer` renders in its fixed
 * `.plano-viewer-overlay` studio layer, preserving scroll position on close.
 * Upload lives behind a crisp "+ Subir plano" button opening a Sheet.
 */
export function PlanosStage({
  upload,
  uploadConfig,
  backfill,
  cards,
  initialQuery,
  t,
}: {
  upload?: ReactNode;
  uploadConfig?: PlanosUploadConfig | null;
  backfill: ReactNode;
  cards: PlanoCard[];
  initialQuery: string;
  t: PlanosGridT;
}) {
  const [uploadOpen, setUploadOpen] = useState(false);
  const closeUpload = useCallback(() => setUploadOpen(false), []);

  const uploadButton = uploadConfig ? (
    <button
      type="button"
      className="btn btn-accent"
      onClick={() => setUploadOpen(true)}
    >
      <Plus size={14} />
      <span>{uploadConfig.t.upload}</span>
    </button>
  ) : upload ?? null;

  return (
    <div className="flex flex-col gap-3.5">
      {backfill && <div className="flex items-center justify-end">{backfill}</div>}
      <PlanosGrid
        docs={cards}
        initialQuery={initialQuery}
        t={t}
        toolbarAction={uploadButton}
        emptyAction={uploadButton}
      />
      {uploadConfig && (
        <Sheet
          open={uploadOpen}
          title={uploadConfig.t.upload}
          subtitle={uploadConfig.t.hint}
          onClose={closeUpload}
          closeLabel={uploadConfig.closeLabel}
        >
          {uploadOpen && (
            <PlanosUpload
              projectId={uploadConfig.projectId}
              t={uploadConfig.t}
              embedded
              onSuccess={closeUpload}
            />
          )}
        </Sheet>
      )}
    </div>
  );
}
