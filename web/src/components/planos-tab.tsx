import type { Document } from "@prisma/client";
import { formatDate, formatRecordTime } from "@/lib/format/datetime";
import { dictionaries, type Lang } from "@/i18n/dictionaries";
import type { PlanoCard } from "@/components/planos-grid";
import { PlanosBackfill } from "@/components/planos-backfill";
import { PlanosStage } from "@/components/planos-stage";
import { isThumbnailableFileType } from "@/lib/thumbs/generate";

type PlanosT = {
  empty: string;
  upload: string;
  file: string;
  choose: string;
  fileRequired: string;
  title: string;
  error: string;
  uploadedBy: string;
  view: string;
  search: string;
  searchCount: string;
  searchEmpty: string;
  searchClear: string;
  updated: string;
  defaultName: string;
  backfill: string;
  backfillProgress: string;
  backfillDone: string;
  back: string;
  zoomIn: string;
  zoomOut: string;
  viewerLoading: string;
  viewerError: string;
  viewerTruncated: string;
  fileTypes: Record<string, string>;
};

export function PlanosTab({
  projectId,
  docs,
  authorMap,
  lang,
  isAdmin,
  canEdit,
  initialQuery,
  t,
}: {
  projectId: string;
  docs: Document[];
  authorMap: Map<string, string>;
  lang: Lang;
  isAdmin: boolean;
  canEdit: boolean;
  initialQuery: string;
  t: PlanosT;
}) {
  const dict = dictionaries[lang];
  const cards: PlanoCard[] = docs.map((d) => {
    const fileName = d.fileName ?? null;
    const name = d.title?.trim() || fileName || t.defaultName.replace("{date}", formatDate(d.createdAt, lang));
    return {
      id: d.id,
      url: d.url,
      thumbUrl: d.thumbKey ? `/api/media/${d.thumbKey}` : null,
      name,
      fileName,
      fileType: d.fileType,
      kind: d.kind,
      uploader: authorMap.get(d.uploadedById) ?? dict.common.unknownName,
      dateText: formatRecordTime(d.createdAt, lang),
    };
  });
  const missing = docs
    .filter((d) => !d.thumbKey && isThumbnailableFileType(d.fileType))
    .map((d) => ({ id: d.id, url: d.url, fileName: d.fileName ?? null }));

  return (
    <PlanosStage
      uploadConfig={
        isAdmin
          ? {
              projectId,
              closeLabel: dict.sheet.close,
              t: {
                upload: t.upload,
                file: t.file,
                choose: t.choose,
                fileRequired: t.fileRequired,
                title: t.title,
                error: t.error,
                hint: dict.ui.uploadPlanHint,
                success: dict.ui.savedChanges,
              },
            }
          : null
      }
      backfill={
        canEdit && missing.length > 0 ? (
          <PlanosBackfill
            projectId={projectId}
            docs={missing}
            t={{ backfill: t.backfill, backfillProgress: t.backfillProgress, backfillDone: t.backfillDone }}
          />
        ) : null
      }
      cards={cards}
      initialQuery={initialQuery}
      t={{
        empty: t.empty,
        emptyHint: dict.ui.uploadPlanHint,
        uploadedBy: t.uploadedBy,
        search: t.search,
        searchCount: t.searchCount,
        searchEmpty: t.searchEmpty,
        searchClear: t.searchClear,
        updated: t.updated,
        back: t.back,
        zoomIn: t.zoomIn,
        zoomOut: t.zoomOut,
        viewerLoading: t.viewerLoading,
        viewerError: t.viewerError,
        viewerTruncated: t.viewerTruncated,
        fitWidth: dict.ui.fitWidth,
        pageOf: dict.ui.pageOf,
        openOriginal: dict.ui.openOriginal,
        zoomHint: dict.ui.zoomHint,
        retry: dict.informes.retry,
        fileTypes: t.fileTypes,
      }}
    />
  );
}
