import Link from "next/link";
import type { Lang } from "@/i18n/dictionaries";
import type { PartidaPreview } from "@/lib/partida/preview";
import { formatRecordTime } from "@/lib/format/datetime";
import { Pin } from "@/components/icons";
import { OverflowMenu } from "@/components/overflow-menu";
import { BudgetFacts } from "@/components/budget-facts";
import { BloqueLabel } from "@/components/bloque-label";
import { LocaleDateInput } from "@/components/locale-date-input";
import { formatDueDate, isPastDue } from "@/lib/partida/due-date";
import { signatureCaption } from "@/lib/format/role";
import { displayProgressEntry } from "@/lib/progress/text";
import { ProgressChart, type ProgressChartCopy } from "@/components/progress-chart";

export type PartidaPanelShell = {
  id: string;
  name: string;
  progressPct: number;
  completedAt: string | null;
  dueDate: string | null;
  tags: string[];
  segmentId?: string | null;
  segmentName: string | null;
  segmentClosedAt: string | null;
};

export type PanelCopy = {
  empty: string;
  noEntries: string;
  newRegistro: string;
  openCuaderno: string;
  editPartida: string;
  panelOffline: string;
  panelClose: string;
  progress: string;
  save: string;
  conclude: string;
  reopen: string;
  concluded: string;
  concludedOn: string;
  rename: string;
  move: string;
  moveTo: string;
  ungrouped: string;
  tagsLabel: string;
  dueDateLabel: string;
  dueLabel: string;
  overdue: string;
  signatures: string;
  noSignatures: string;
  /** "Firmar": the link to the cuaderno's signing form. */
  sign: string;
  moreActions: string;
  /** Optional hint explaining how to reach 100% via Conclude. */
  concludeHint?: string;
  /** Labels for the entry category enum, the same ones the composer offers. */
  categories: Record<string, string>;
  progressEntry: string;
  history: ProgressChartCopy;
  budget?: {
    blockTitle: string;
    code: string;
    description: string;
    unit: string;
    quantity: string;
    emptyQuantity: string;
    source: string;
    fileLink: string;
  };
};

type SegmentOption = { id: string; name: string };

/**
 * What sits inside the "Más acciones" menu. Each action keeps its own form and
 * server action; only where it sits changed. Exported so tests can render the
 * items without opening the menu.
 */
export function PanelMoreItems({
  partidaId, name, concluded, segmentClosed, dueDate, tags, segmentId, lang, t, busy, segments,
  onConclude, onReopen, onRename, onMove, onTags, onDueDate,
}: {
  partidaId: string;
  name: string;
  concluded: boolean;
  segmentClosed: boolean;
  dueDate: string | null;
  tags: string[];
  segmentId: string;
  lang: Lang;
  t: PanelCopy;
  busy: boolean;
  segments: SegmentOption[];
  onConclude: (partidaId: string) => void;
  onReopen: (partidaId: string) => void;
  onRename: (partidaId: string, name: string) => void;
  onMove: (partidaId: string, segmentId: string) => void;
  onTags: (partidaId: string, tags: string) => void;
  onDueDate: (partidaId: string, dueDate: string) => void;
}) {
  return (
    <>
      {!concluded && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onConclude(partidaId);
          }}
        >
          <button type="submit" className="btn btn-ghost partida-detail-action" disabled={busy}>
            {t.conclude}
          </button>
        </form>
      )}
      {concluded && !segmentClosed && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onReopen(partidaId);
          }}
        >
          <button type="submit" className="btn btn-ghost partida-detail-action" disabled={busy}>
            {t.reopen}
          </button>
        </form>
      )}
      <details className="inline-edit">
        <summary className="btn btn-ghost partida-detail-action">{t.editPartida}</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onRename(partidaId, String(new FormData(e.currentTarget).get("name") ?? ""));
          }}
        >
          <label className="form-label" htmlFor={`rename-${partidaId}`}>{t.rename}</label>
          <input id={`rename-${partidaId}`} name="name" defaultValue={name} required className="input" key={`name-${partidaId}`} />
          <button type="submit" className="btn btn-ghost" disabled={busy}>{t.save}</button>
        </form>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onDueDate(partidaId, String(new FormData(e.currentTarget).get("dueDate") ?? ""));
          }}
        >
          <label className="form-label" htmlFor={`due-${partidaId}`}>{t.dueDateLabel}</label>
          <LocaleDateInput
            id={`due-${partidaId}`}
            name="dueDate"
            lang={lang}
            defaultValue={dueDate ?? ""}
            className="input"
            key={`due-${partidaId}`}
          />
          <button type="submit" className="btn btn-ghost" disabled={busy}>{t.save}</button>
        </form>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onMove(partidaId, String(new FormData(e.currentTarget).get("segmentId") ?? ""));
          }}
        >
          <label className="form-label" htmlFor={`move-${partidaId}`}>{t.moveTo}</label>
          <select
            id={`move-${partidaId}`}
            name="segmentId"
            defaultValue={segmentId}
            className="input"
            key={`seg-${partidaId}`}
          >
            <option value="">{t.ungrouped}</option>
            {segments.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <button type="submit" className="btn btn-ghost" disabled={busy}>{t.save}</button>
        </form>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onTags(partidaId, String(new FormData(e.currentTarget).get("tags") ?? ""));
          }}
        >
          <label className="form-label" htmlFor={`tags-${partidaId}`}>{t.tagsLabel}</label>
          <input
            id={`tags-${partidaId}`}
            name="tags"
            defaultValue={tags.join(", ")}
            className="input"
            key={`tags-${partidaId}`}
          />
          <button type="submit" className="btn btn-ghost" disabled={busy}>{t.save}</button>
        </form>
      </details>
    </>
  );
}

/**
 * The partida preview's body. The workspace renders it inside the side sheet,
 * which carries the title (the partida name) and the close button.
 */
export function PartidaPanelView({
  shell,
  preview,
  loadingPreview = false,
  canEdit,
  lang,
  nowMs,
  t,
  formError,
  busy,
  offline,
  segments,
  onProgress,
  onConclude,
  onReopen,
  onRename,
  onMove,
  onTags,
  onDueDate,
}: {
  shell: PartidaPanelShell;
  preview: PartidaPreview | null;
  loadingPreview?: boolean;
  canEdit: boolean;
  lang: Lang;
  /** Server clock for overdue checks so SSR and client hydration agree across midnight. */
  nowMs?: number;
  t: PanelCopy;
  formError: string | null;
  busy: boolean;
  offline: boolean;
  segments: SegmentOption[];
  onProgress: (partidaId: string, progressPct: number) => void;
  onConclude: (partidaId: string) => void;
  onReopen: (partidaId: string) => void;
  onRename: (partidaId: string, name: string) => void;
  onMove: (partidaId: string, segmentId: string) => void;
  onTags: (partidaId: string, tags: string) => void;
  onDueDate: (partidaId: string, dueDate: string) => void;
}) {
  const name = preview?.name ?? shell.name;
  const progressPct = preview?.progressPct ?? shell.progressPct;
  const completedAt = preview?.completedAt ?? shell.completedAt;
  const tags = preview?.tags ?? shell.tags;
  const segmentName = preview?.segment?.name ?? shell.segmentName;
  const segmentClosed = Boolean(preview?.segment?.closedAt ?? shell.segmentClosedAt);
  const concluded = Boolean(completedAt);
  // A cleared date is null on the preview, so don't fall back to the row's.
  const dueDate = preview ? preview.dueDate : shell.dueDate;
  const now = nowMs !== undefined ? new Date(nowMs) : undefined;
  const showEdit = canEdit;
  // Firmas only matter once the partida is concluded or already carries one.
  const showSignatures = concluded || (preview?.signatures.length ?? 0) > 0;

  const needsSignature = concluded && Boolean(completedAt)
    && !(preview?.signatures ?? []).some((sig) => new Date(sig.signedAt).getTime() >= new Date(completedAt as string).getTime());
  const moreMenu = (
    <OverflowMenu label={t.moreActions} closeOnSubmit>
      <PanelMoreItems
        partidaId={shell.id} name={name} concluded={concluded} segmentClosed={segmentClosed}
        dueDate={dueDate} tags={tags} segmentId={preview?.segment?.id ?? shell.segmentId ?? ""} lang={lang} t={t} busy={busy} segments={segments}
        onConclude={onConclude} onReopen={onReopen} onRename={onRename} onMove={onMove} onTags={onTags} onDueDate={onDueDate}
      />
    </OverflowMenu>
  );

  return (
    <div className="partida-preview">
      <div className="partida-preview-head">
        {segmentName && <BloqueLabel name={segmentName} />}
        {concluded
          ? <span className="state-badge is-concluded">{t.concluded}</span>
          : <span className="state-badge is-active tabular">{progressPct}%</span>}
      </div>
      {preview?.budget && t.budget && <BudgetFacts budget={preview.budget} t={t.budget} />}
      {dueDate && (
        <p className="partida-due mono">
          {t.dueLabel}: {formatDueDate(dueDate, lang)}
          {!concluded && isPastDue(dueDate, now) && <span className="pending-status is-overdue">{t.overdue}</span>}
        </p>
      )}
      <div className="panel-progress-track" aria-hidden="true">
        <i className={`panel-progress-band${concluded ? " is-done" : ""}`} style={{ width: `${Math.min(Math.max(progressPct, 0), 100)}%` }} />
      </div>
      {preview?.progress && (
        <ProgressChart
          points={preview.progress.points}
          pace={preview.progress.pace}
          lastChange={preview.progress.lastChange}
          since={preview.progress.since}
          concluded={concluded}
          lang={lang}
          t={t.history}
        />
      )}
      <div className="panel-actions">
        {/* On a concluded partida the signature is the one primary action. */}
        <Link href={`/app/partidas/${shell.id}#composer`} className={concluded ? "btn btn-ghost" : "btn btn-accent"}>{t.newRegistro}</Link>
        <Link href={`/app/partidas/${shell.id}`} className="btn btn-ink">{t.openCuaderno}</Link>
        {showEdit && moreMenu}
      </div>
      {offline && (
        <p role="alert" className="capture-notice is-failed">
          <span>{t.panelOffline}</span>
          <Link href={`/app/partidas/${shell.id}`} className="btn btn-ghost btn-sm mt-2 inline-flex">{t.openCuaderno}</Link>
        </p>
      )}
      {formError && (
        <p role="alert" className="form-error mt-0 mb-2.5">{formError}</p>
      )}
      {concluded && (
        <div className="mb-2.5">
          <div className="mono tabular text-xs font-semibold">{t.concluded} · 100%</div>
          {completedAt && (
            <div className="kicker text-steel mt-0.5">
              {t.concludedOn} {formatRecordTime(new Date(completedAt), lang)}
            </div>
          )}
        </div>
      )}
      {loadingPreview && !preview && !offline && (
        <div className="skel my-3" role="status" aria-busy="true">
          <div className="skel-line" />
          <div className="skel-line" />
          <div className="skel-line is-short" />
        </div>
      )}
      {preview && preview.registros.length === 0 && <p className="text-steel text-sm">{t.noEntries}</p>}
      {preview?.registros.map((r) => (
        <div key={r.id} className="panel-entry">
          {r.firstImageUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={r.firstImageUrl} alt="" className="panel-thumb" />
          )}
          <div className="min-w-0 flex-1">
            <div className="mono text-steel text-xs flex flex-wrap items-center gap-x-2 gap-y-1 mb-1">
              {r.category && <span className="uppercase">{t.categories[r.category] ?? r.category}</span>}
              {r.locationLabel && (
                <span className="inline-flex items-center gap-1">
                  <Pin size={12} />
                  {r.locationLabel}
                </span>
              )}
              <span>{formatRecordTime(new Date(r.serverCreatedAt), lang)}</span>
              {r.authorName && <span>{r.authorName}</span>}
            </div>
            {r.text && (
              <p className="text-sm m-0 leading-relaxed">
                {displayProgressEntry(r.text, r.category, r.progressPct, t.progressEntry)}
              </p>
            )}
          </div>
        </div>
      ))}
      {showEdit && !concluded && (
        <div className="mt-3">
          <form
            className="progress-edit"
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              const n = Number(fd.get("progressPct"));
              if (!Number.isFinite(n)) return;
              onProgress(shell.id, n);
            }}
          >
            <label className="form-label" htmlFor={`panel-progress-${shell.id}`}>{t.progress}</label>
            <input
              id={`panel-progress-${shell.id}`}
              type="number"
              name="progressPct"
              min={0}
              max={99}
              step={1}
              defaultValue={Math.min(progressPct, 99)}
              key={`progress-${shell.id}-${Math.min(progressPct, 99)}`}
              className="input"
            />
            <button type="submit" className="btn btn-ghost" disabled={busy}>{t.save}</button>
          </form>
          {t.concludeHint && <p className="text-steel text-xs mt-1.5 mb-0">{t.concludeHint}</p>}
        </div>
      )}
      {preview && showSignatures && (
        <section className="panel-signatures" aria-label={t.signatures}>
          <h3 className="kicker">{t.signatures}</h3>
          {preview.signatures.length === 0 && <p className="text-steel">{t.noSignatures}</p>}
          {preview.signatures.map((s) => (
            <p key={s.id} className="panel-signature">
              {signatureCaption(s.signerName, s.signerRole, new Date(s.signedAt), lang)}
            </p>
          ))}
          {/* Every concluded partida needs a signature made after it was concluded, so the way to it stays in plain sight. */}
          {needsSignature && (
            <Link href={`/app/partidas/${shell.id}#firma`} className="btn btn-accent partida-detail-action">{t.sign}</Link>
          )}
        </section>
      )}
    </div>
  );
}
