"use client";
import { useState, type ReactNode } from "react";
import { PlanosGrid, type PlanoCard } from "@/components/planos-grid";

type GridT = {
  empty: string;
  uploadedBy: string;
  search: string;
  searchCount: string;
  searchEmpty: string;
  searchClear: string;
  updated: string;
  back: string;
  zoomIn: string;
  zoomOut: string;
  viewerLoading: string;
  viewerError: string;
  viewerTruncated: string;
  fileTypes: Record<string, string>;
};

/** Hides the upload form while a plan is open so the page is the viewer. */
export function PlanosStage({
  upload, backfill, cards, initialQuery, t,
}: {
  upload: ReactNode;
  backfill: ReactNode;
  cards: PlanoCard[];
  initialQuery: string;
  t: GridT;
}) {
  const [viewing, setViewing] = useState(false);
  return (
    <div>
      {!viewing && upload}
      {!viewing && backfill}
      <PlanosGrid docs={cards} initialQuery={initialQuery} t={t} onViewingChange={setViewing} />
    </div>
  );
}
