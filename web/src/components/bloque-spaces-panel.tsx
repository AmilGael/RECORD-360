import Link from "next/link";
import type { AttachmentType, Document, DocumentKind, Registro } from "@prisma/client";
import type { Lang } from "@/i18n/dictionaries";
import { formatTimestamp } from "@/lib/format/datetime";
import { displayProgressEntry } from "@/lib/progress/text";
import type { ReactNode } from "react";
import { PlanosUpload } from "@/components/planos-upload";
import { SubmitButton } from "@/components/submit-button";
import { resolveReminderForm } from "@/app/actions/reminders";
import { closeSegmentForm, reopenSegmentForm } from "@/app/actions/lifecycle";
import { OverflowMenu } from "@/components/overflow-menu";
import { InlineActionForm } from "@/components/inline-action-form";
import { spaceHref, type PreservedParams } from "@/lib/project/space-links";
import { SealChip } from "@/components/seal-chip";

type SegmentSummary = { id: string; name: string; progress: number; count: number; closedAt: Date | string | null };
// "Indicadores" was removed in WS4F: its core numbers (progress %, partida
// count) duplicated the Analítica tab's per-bloque breakdown, and the remaining
// block-scoped extras were not worth a nav entry. "Solicitudes" is
// block-scoped here: requests created from this space are locked to the
// selected bloque.
//
// "Planos" and "Levantamientos" were removed from the block workspace by
// product decision. This reverses the earlier WS4F call to keep "Planos" here
// as the only place to attach a document to a specific bloque — that upload
// path is intentionally gone; project-wide plano uploads live on the project's
// own Planos tab (/app/projects/<id>/planos). Documents already attached to a segment stay in
// the database but are no longer surfaced here. The kind-backed rendering below
// is still live: "Ideas" uses it.
export type SpaceKey = "cuaderno" | "solicitudes" | "ideas" | "media" | "recordatorios";
type MediaItem = { id: string; url: string; fileType: AttachmentType; text: string | null; createdAt: Date };
type NoteItem = Pick<Registro, "id" | "text" | "serverCreatedAt" | "hash" | "partidaId" | "category" | "progressPct"> & { partidaName: string };
type ReminderItem = NoteItem & { resolvedAt: Date | null };

const SPACES: { key: SpaceKey; kind?: DocumentKind }[] = [
  { key: "cuaderno" },
  { key: "solicitudes" },
  { key: "ideas", kind: "IDEA" },
  { key: "media" },
  { key: "recordatorios" },
];

type SpaceCopy = {
  spaceLog: string; spaceRequests: string; spaceIdeas: string; spaceMedia: string; spaceReminders: string;
};

function spaceLabel(key: SpaceKey, t: SpaceCopy) {
  if (key === "cuaderno") return t.spaceLog;
  if (key === "solicitudes") return t.spaceRequests;
  if (key === "ideas") return t.spaceIdeas;
  if (key === "media") return t.spaceMedia;
  return t.spaceReminders;
}

export function BloqueSpacesPanel({
  projectId, segments, selectedSegmentId, selectedSpace, docs, notes, media, reminders, remindersShowResolved, remindersOpenHref, remindersResolvedHref, requestsContent, canUpload, canResolve, canManageLifecycle, preserved, lang, t,
}: {
  projectId: string;
  segments: SegmentSummary[];
  selectedSegmentId: string | null;
  selectedSpace: SpaceKey;
  docs: Document[];
  notes: NoteItem[];
  media: MediaItem[];
  reminders: ReminderItem[];
  remindersShowResolved: boolean;
  remindersOpenHref: string;
  remindersResolvedHref: string;
  requestsContent?: ReactNode;
  canUpload: boolean;
  canResolve: boolean;
  canManageLifecycle: boolean;
  preserved: PreservedParams;
  lang: Lang;
  t: {
    emptyDocs: string; upload: string; file: string; choose: string; fileRequired: string; uploadByKind: Record<DocumentKind, string>; title: string; error: string; uploadedBy: string; view: string; resolve: string;
    blockClosed: string; closeBlock: string; reopenBlock: string; moreActions: string;
    remindersOpen: string; remindersResolved: string; remindersResolvedEmpty: string; reminderResolvedAt: string;
    spacesNav: string; blocksNav: string;
    spaceLog: string; spaceRequests: string; spaceIdeas: string; spaceMedia: string; spaceReminders: string;
    notesEmptyBlock: string; entryNoText: string; remindersNoneDue: string; mediaNone: string;
    progressEntry: string;
    spaceTrail: string; partidasWord: string; mediaKinds: Record<AttachmentType, string>; sealWord: string;
  };
}) {
  if (segments.length === 0 || !selectedSegmentId) return null;
  const selected = segments.find((s) => s.id === selectedSegmentId) ?? segments[0];
  const space = SPACES.find((s) => s.key === selectedSpace) ?? SPACES[0];
  const isClosed = Boolean(selected.closedAt);
  const grouped = media.reduce<Record<AttachmentType, MediaItem[]>>((acc, item) => {
    acc[item.fileType] ??= [];
    acc[item.fileType].push(item);
    return acc;
  }, { IMAGE: [], VIDEO: [], PDF: [], AUDIO: [], SPREADSHEET: [] });

  return (
    // Bloque switcher and spaces sit above the open space so users never have to
    // scroll past dozens of items to switch bloques.
    <section className="space-panel" id="bloque-cuaderno" tabIndex={-1}>
      <nav className="space-nav space-bloques" aria-label={t.blocksNav}>
        <div className="space-nav-title">{t.blocksNav}</div>
        {segments.map((s) => (
          <Link key={s.id} href={spaceHref(projectId, preserved, s.id, selectedSpace)} className={`space-block${s.id === selected.id ? " is-on" : ""}`}>
            <span>{s.name}</span>
            <span className="tabular">{s.progress}%</span>
          </Link>
        ))}
      </nav>
      <nav className="space-nav space-spaces" aria-label={t.spacesNav}>
        <div className="space-nav-title">{t.spacesNav}</div>
        {SPACES.map((s) => (
          <Link key={s.key} href={spaceHref(projectId, preserved, selected.id, s.key)} className={`space-link${s.key === selectedSpace ? " is-on" : ""}`}>{spaceLabel(s.key, t)}</Link>
        ))}
      </nav>
      <div className="space-main">
        <div className="space-head">
          <div>
            <div className="mono text-steel text-xs">{t.spaceTrail} / {spaceLabel(space.key, t)}</div>
            <h2 className="h-md space-title">
              {selected.name}
              {isClosed && <span className="state-badge is-archived">{t.blockClosed}</span>}
            </h2>
          </div>
          <div className="space-head-side">
            <div className="space-meter"><span className="tabular">{selected.progress}%</span><small className="tabular">{selected.count} {t.partidasWord}</small></div>
            {canManageLifecycle && (
              <OverflowMenu label={t.moreActions}>
                <InlineActionForm action={isClosed ? reopenSegmentForm : closeSegmentForm}>
                  <input type="hidden" name="segmentId" value={selected.id} />
                  <SubmitButton className="icon-action bloque-menu-item">
                    {isClosed ? t.reopenBlock : t.closeBlock}
                  </SubmitButton>
                </InlineActionForm>
              </OverflowMenu>
            )}
          </div>
        </div>

        {space.kind && (
          <>
            {canUpload && <PlanosUpload projectId={projectId} segmentId={selected.id} kind={space.kind} t={{ upload: t.uploadByKind[space.kind] ?? t.upload, file: t.file, choose: t.choose, fileRequired: t.fileRequired, title: t.title, error: t.error }} />}
            <DocList docs={docs} lang={lang} t={t} />
          </>
        )}
        {space.key === "cuaderno" && <NotesList notes={notes} lang={lang} empty={t.notesEmptyBlock} entryNoText={t.entryNoText} sealWord={t.sealWord} progressEntry={t.progressEntry} />}
        {space.key === "solicitudes" && requestsContent}
        {space.key === "media" && <MediaGroups grouped={grouped} empty={t.mediaNone} kinds={t.mediaKinds} />}
        {space.key === "recordatorios" && (
          <RemindersList
            reminders={reminders}
            lang={lang}
            canResolve={canResolve}
            showingResolved={remindersShowResolved}
            openHref={remindersOpenHref}
            resolvedHref={remindersResolvedHref}
            t={{
              resolve: t.resolve,
              open: t.remindersOpen,
              resolved: t.remindersResolved,
              resolvedEmpty: t.remindersResolvedEmpty,
              resolvedAt: t.reminderResolvedAt,
              noneDue: t.remindersNoneDue,
              entryNoText: t.entryNoText,
              sealWord: t.sealWord,
              progressEntry: t.progressEntry,
            }}
          />
        )}
      </div>
    </section>
  );
}

function DocList({ docs, lang, t }: { docs: Document[]; lang: Lang; t: { emptyDocs: string; uploadedBy: string; view: string } }) {
  return (
    <div className="repo-list">
      {docs.length === 0 && <div className="repo-list-empty">{t.emptyDocs}</div>}
      {docs.map((d) => (
        <div key={d.id} className="cr-row justify-between items-center">
          <span className="cr-main">
            <span className="cr-title">{d.title || d.url.split("/").pop()}</span>
            <span className="cr-meta">{formatTimestamp(d.createdAt, lang)}</span>
          </span>
          <a href={d.url} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm shrink-0">
            {t.view}
          </a>
        </div>
      ))}
    </div>
  );
}

function NotesList({ notes, lang, empty, entryNoText, sealWord, progressEntry }: { notes: NoteItem[]; lang: Lang; empty: string; entryNoText: string; sealWord: string; progressEntry: string }) {
  return (
    <div className="repo-list">
      {notes.length === 0 && <div className="repo-list-empty">{empty}</div>}
      {notes.map((n) => (
        <div key={n.id} className="cr-row">
          <div className="cr-main">
            <Link href={`/app/partidas/${n.partidaId}`} className="cr-link">
              <span className="cr-title">{n.partidaName}</span>
              <span className="cr-meta">{formatTimestamp(n.serverCreatedAt, lang)}</span>
              <span className="block mt-1.5">{displayProgressEntry(n.text, n.category, n.progressPct, progressEntry) ?? entryNoText}</span>
            </Link>
            <SealChip app label={sealWord} hash={n.hash} />
          </div>
        </div>
      ))}
    </div>
  );
}

function RemindersList({
  reminders, lang, canResolve, showingResolved, openHref, resolvedHref, t,
}: {
  reminders: ReminderItem[];
  lang: Lang;
  canResolve: boolean;
  showingResolved: boolean;
  openHref: string;
  resolvedHref: string;
  t: { resolve: string; open: string; resolved: string; resolvedEmpty: string; resolvedAt: string; noneDue: string; entryNoText: string; sealWord: string; progressEntry: string };
}) {
  return (
    <>
      {/* Open/Resolved is a view switch over one list, not two features — a
          segmented control keeps that relationship legible and makes the
          resolved history discoverable from the place items disappear from. */}
      <div className="seg-toggle" role="group" aria-label={t.open + " / " + t.resolved}>
        <Link href={openHref} className={`seg-toggle-item${showingResolved ? "" : " is-on"}`} aria-current={showingResolved ? undefined : "true"}>{t.open}</Link>
        <Link href={resolvedHref} className={`seg-toggle-item${showingResolved ? " is-on" : ""}`} aria-current={showingResolved ? "true" : undefined}>{t.resolved}</Link>
      </div>
      <div className="repo-list">
        {reminders.length === 0 && (
          <div className="repo-list-empty">
            {showingResolved ? t.resolvedEmpty : t.noneDue}
          </div>
        )}
        {reminders.map((n) => (
          <div key={n.id} className="cr-row justify-between items-start">
            <div className="cr-main">
              <Link href={`/app/partidas/${n.partidaId}`} className="cr-link">
                <span className="cr-title">{n.partidaName}</span>
                <span className="cr-meta">{formatTimestamp(n.serverCreatedAt, lang)}</span>
                <span className="block mt-1.5">{displayProgressEntry(n.text, n.category, n.progressPct, t.progressEntry) ?? t.entryNoText}</span>
              </Link>
              <SealChip app label={t.sealWord} hash={n.hash} />
            </div>
            {/* Resolved rows show WHEN they were resolved instead of an action:
                the state is terminal, so offering the button would be a no-op. */}
            {n.resolvedAt ? (
              <span className="state-badge is-active shrink-0">
                {t.resolvedAt} {formatTimestamp(n.resolvedAt, lang)}
              </span>
            ) : canResolve ? (
              <InlineActionForm action={resolveReminderForm} className="inline-confirm shrink-0">
                <input type="hidden" name="registroId" value={n.id} />
                <SubmitButton className="btn btn-ghost btn-sm">{t.resolve}</SubmitButton>
              </InlineActionForm>
            ) : null}
          </div>
        ))}
      </div>
    </>
  );
}

function MediaGroups({ grouped, empty, kinds }: { grouped: Record<AttachmentType, MediaItem[]>; empty: string; kinds: Record<AttachmentType, string> }) {
  return (
    <div className="media-groups">
      {(["IMAGE", "VIDEO", "AUDIO", "PDF"] as AttachmentType[]).map((kind) => (
        <div key={kind} className="media-group">
          <div className="media-group-head">{kinds[kind]}</div>
          {grouped[kind].length === 0 ? <span className="text-steel">{empty}</span> : grouped[kind].map((m) => (
            <a key={m.id} href={m.url} target="_blank" rel="noopener noreferrer">{m.text || m.url.split("/").pop()}</a>
          ))}
        </div>
      ))}
    </div>
  );
}
