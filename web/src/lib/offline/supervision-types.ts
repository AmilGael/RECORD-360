export type SupervisionPriority = "LOW" | "MEDIUM" | "CRITICAL";

export type DraftPhoto = {
  clientPhotoId: string;
  view: Blob;
  pdf: Blob;
};

export type DraftObservation = {
  clientId: string;
  segmentId: string | null;
  priority: SupervisionPriority;
  description: string;
  photos: DraftPhoto[];
};

export type SupervisionDraftStatus = "draft" | "pending" | "syncing" | "blocked" | "error";

export type SupervisionDraft = {
  id: string;
  userId: string;
  projectId: string;
  startedAt: string;
  clientCapturedAt: string | null;
  observations: DraftObservation[];
  /** The observation still being filled in. Kept so closing the app does not drop it. */
  editing?: Omit<DraftObservation, "clientId"> | null;
  status: SupervisionDraftStatus;
  errorCode?: string;
  attempts: number;
  nextAttemptAt?: number;
  /** Client photo IDs already confirmed on the server during a previous partial upload. */
  verifiedPhotoIds?: string[];
};
