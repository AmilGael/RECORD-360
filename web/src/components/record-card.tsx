import type { Registro, Attachment, Location } from "@prisma/client";
import { formatRecordTime, formatTimestamp } from "@/lib/format/datetime";
import type { Lang } from "@/i18n/dictionaries";
import Link from "next/link";
import { Pin, Check, AlertCircle, FileText } from "@/components/icons";
import { SealChip } from "@/components/seal-chip";
import { RecordMediaGrid, type RecordMediaLabels } from "@/components/record-media-grid";
import { formatCoords } from "@/lib/format/coords";
import { displayProgressEntry } from "@/lib/progress/text";

type RecordT = {
  synced: string;
  sealed: string;
  sealedNoLocation: string;
  sealImmutable: string;
  sealWord: string;
  correct?: string;
  reply?: string;
  by?: string;
  document?: string;
  capturado?: string;
  sellado?: string;
  categoryFallback: string;
  replyFallback: string;
  progressEntry: string;
  categories: Record<string, string>;
  /** Lightbox copy for the photo/video grid; every caller passes it localized. */
  media: Omit<RecordMediaLabels, "tile">;
};
type RegistroWithRelations = Registro & {
  attachments: Attachment[];
  location: Location | null;
  replyTo?: (Pick<Registro, "id" | "text" | "hash"> & { category?: string | null; progressPct?: number | null }) | null;
  clientCapturedAt?: Date | string | null;
};

export function RecordCard({
  r, t, lang, authorName, correctionHref, replyHref,
}: {
  r: RegistroWithRelations;
  t: RecordT;
  lang: Lang;
  authorName?: string | null;
  correctionHref?: string;
  replyHref?: string;
}) {
  const capturedRaw = r.clientCapturedAt ? new Date(r.clientCapturedAt) : null;
  const sealedDate = r.serverCreatedAt instanceof Date ? r.serverCreatedAt : new Date(r.serverCreatedAt);
  const showDual =
    capturedRaw !== null &&
    Math.abs(sealedDate.getTime() - capturedRaw.getTime()) > 60_000;

  // Recent cards keep the relative line ("hace 5 min") above the zoned time;
  // past a day formatTimestamp would only repeat the absolute time.
  const ageMs = Date.now() - sealedDate.getTime();
  const recent = ageMs >= 0 && ageMs < 24 * 60 * 60_000;
  const ts = formatTimestamp(sealedDate, lang);
  const sealedAt = formatRecordTime(sealedDate, lang);
  const coords =
    r.gpsLat !== null && r.gpsLng !== null
      ? formatCoords(Number(r.gpsLat), Number(r.gpsLng), lang)
      : null;

  const categoryLabel = r.category ? t.categories[r.category] ?? r.category : t.categoryFallback;

  const visualMedia = r.attachments.filter((a) => a.fileType === "IMAGE" || a.fileType === "VIDEO");
  const audioMedia = r.attachments.filter((a) => a.fileType === "AUDIO");
  const docMedia = r.attachments.filter(
    (a) => a.fileType !== "IMAGE" && a.fileType !== "VIDEO" && a.fileType !== "AUDIO",
  );
  const mediaCaption = [authorName, sealedAt].filter(Boolean).join(" · ") || undefined;

  return (
    <article className="record-card">
      <header className="record-head">
        <div className="record-head-author">
          <span className="state-badge">{categoryLabel}</span>
          {authorName && (
            <span className="text-ink">
              {t.by ? `${t.by} ` : ""}
              {authorName}
            </span>
          )}
        </div>
        <div className="record-head-meta tabular">
          {showDual && capturedRaw ? (
            <>
              <span>{t.capturado ?? "Capturado"}: {formatRecordTime(capturedRaw, lang)}</span>
              <span aria-hidden="true">·</span>
              <span>{t.sellado ?? "Sellado"}: {sealedAt}</span>
            </>
          ) : (
            <>
              {recent && (
                <>
                  <span>{ts}</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span>{sealedAt}</span>
            </>
          )}
        </div>
      </header>
      <div className="record-body">
        {r.location && (
          <div className="mono text-steel text-xs flex items-center gap-1.5 mb-2">
            <Pin size={12} />
            <span>{r.location.label}</span>
          </div>
        )}
        {r.replyTo && (
          <div className="reply-quote">
            <span>
              {displayProgressEntry(r.replyTo.text, r.replyTo.category, r.replyTo.progressPct, t.progressEntry) ?? t.replyFallback}
            </span>
            <SealChip app label={t.sealWord} hash={r.replyTo.hash} />
          </div>
        )}
        {r.text && (
          <p className="record-note">{displayProgressEntry(r.text, r.category, r.progressPct, t.progressEntry)}</p>
        )}

        {visualMedia.length > 0 && (
          <RecordMediaGrid
            items={visualMedia.map((a) => ({
              id: a.id,
              url: a.url,
              kind: a.fileType === "VIDEO" ? "video" : "image",
            }))}
            caption={mediaCaption}
            labels={{ ...t.media, tile: categoryLabel }}
          />
        )}

        {audioMedia.length > 0 && (
          <div className="record-audio-list">
            {audioMedia.map((a) => (
              <div key={a.id} className="record-audio-item">
                <audio src={a.url} controls />
              </div>
            ))}
          </div>
        )}

        {docMedia.length > 0 && (
          <div className="record-doc-list">
            {docMedia.map((a) => (
              <a
                key={a.id}
                href={a.url}
                target="_blank"
                rel="noopener noreferrer"
                className="record-doc-link"
              >
                <FileText size={14} />
                <span>{t.document ?? "Document"}</span>
              </a>
            ))}
          </div>
        )}

        <div className="record-status-chips mt-3">
          {r.idempotencyKey && <div className="location-chip is-synced"><Check size={12} />{t.synced}</div>}
          <div className={`location-chip${coords ? "" : " is-missing"}`}>
            {coords ? <Pin size={12} /> : <AlertCircle size={12} />}
            {coords ? `${t.sealed} · ${coords}` : t.sealedNoLocation}
          </div>
        </div>

        <footer className="record-footer">
          <SealChip app className="record-seal m-0" label={t.sealImmutable} hash={r.hash} />
          {(correctionHref || replyHref) && (
            <div className="record-actions">
              {correctionHref && (
                <Link href={correctionHref} className="record-action-link">
                  {t.correct ?? "Correct"}
                </Link>
              )}
              {replyHref && (
                <Link href={replyHref} className="record-action-link">
                  {t.reply ?? "Reply"}
                </Link>
              )}
            </div>
          )}
        </footer>
      </div>

    </article>
  );
}
