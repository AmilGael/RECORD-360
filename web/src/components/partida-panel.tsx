import Link from "next/link";
import type { Lang } from "@/i18n/dictionaries";
import type { PartidaPreview } from "@/lib/partida/preview";
import { formatRecordTime } from "@/lib/format/datetime";
import { Pin } from "@/components/icons";
import { OverflowMenu } from "@/components/overflow-menu";
import { BloqueLabel } from "@/components/bloque-label";
import { LocaleDateInput } from "@/components/locale-date-input";
import { formatDueDate, isPastDue } from "@/lib/partida/due-date";
import { signatureCaption } from "@/lib/format/role";

export type PartidaPanelShell = {
  id: string;
  name: string;
  progressPct: number;
  completedAt: string | null;
  dueDate: string | null;
  tags: string[];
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
  /** Labels for the entry category enum, the same ones the composer offers. */
  categories: Record<string, string>;
};

type SegmentOption = { id: string; name: string };

/**
 * The partida preview's body. The workspace renders it inside the side sheet,
 * which carries the title (the partida name) and the close button.
 */
export function PartidaPanelView({
  shell,
  preview,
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

  // Secondary actions live in one disclosure so the panel leads with the
  // registro, the cuaderno and the avance. Each keeps its own form and
  // server action; only where it sits changed.
  const moreMenu = (
    <OverflowMenu label={t.moreActions} closeOnSubmit>
      {!concluded && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onConclude(shell.id);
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
                  onReopen(shell.id);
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
                onRename(shell.id, String(new FormData(e.currentTarget).get("name") ?? ""));
              }}
            >
              <label className="form-label" htmlFor={`rename-${shell.id}`}>{t.rename}</label>
              <input id={`rename-${shell.id}`} name="name" defaultValue={name} required className="input" key={`name-${shell.id}-${name}`} />
              <button type="submit" className="btn btn-ghost" disabled={busy}>{t.save}</button>
            </form>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onDueDate(shell.id, String(new FormData(e.currentTarget).get("dueDate") ?? ""));
              }}
            >
              <label className="form-label" htmlFor={`due-${shell.id}`}>{t.dueDateLabel}</label>
              <LocaleDateInput
                id={`due-${shell.id}`}
                name="dueDate"
                lang={lang}
                defaultValue={dueDate ?? ""}
                className="input"
                key={`due-${shell.id}-${dueDate ?? ""}`}
              />
              <button type="submit" className="btn btn-ghost" disabled={busy}>{t.save}</button>
            </form>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onMove(shell.id, String(new FormData(e.currentTarget).get("segmentId") ?? ""));
              }}
            >
              <label className="form-label" htmlFor={`move-${shell.id}`}>{t.moveTo}</label>
              <select
                id={`move-${shell.id}`}
                name="segmentId"
                defaultValue={preview?.segment?.id ?? ""}
                className="input"
                key={`seg-${shell.id}-${preview?.segment?.id ?? ""}`}
              >
                <option value="">{t.ungrouped}</option>
                {segments.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <button type="submit" className="btn btn-ghost" disabled={busy}>{t.save}</button>
            </form>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onTags(shell.id, String(new FormData(e.currentTarget).get("tags") ?? ""));
              }}
            >
              <label className="form-label" htmlFor={`tags-${shell.id}`}>{t.tagsLabel}</label>
              <input
                id={`tags-${shell.id}`}
                name="tags"
                defaultValue={tags.join(", ")}
                className="input"
                key={`tags-${shell.id}-${tags.join(",")}`}
              />
              <button type="submit" className="btn btn-ghost" disabled={busy}>{t.save}</button>
            </form>
          </details>
    </OverflowMenu>
  );

  return (
    <div className="partida-preview">
        <div className="partida-preview-head">
          {segmentName && <BloqueLabel name={segmentName} />}
          {concluded
            ? <span className="state-badge is-concluded">{t.concluded}</span>
            : <span className="state-badge is-active">{progressPct}%</span>}
        </div>
        {dueDate && (
          <p className="partida-due mono">
            {t.dueLabel}: {formatDueDate(dueDate, lang)}
            {!concluded && isPastDue(dueDate, now) && <span className="pending-status is-overdue">{t.overdue}</span>}
          </p>
        )}
        <div className="panel-progress-track" aria-hidden="true">
          <i className={`panel-progress-band${concluded ? " is-done" : ""}`} style={{ width: `${Math.min(Math.max(progressPct, 0), 100)}%` }} />
        </div>
        <div className="panel-actions">
          <Link href={`/app/partidas/${shell.id}#composer`} className="btn btn-accent">{t.newRegistro}</Link>
          <Link href={`/app/partidas/${shell.id}`} className="btn btn-ink">{t.openCuaderno}</Link>
          {showEdit && moreMenu}
        </div>
        {offline && (
          <p role="alert" className="capture-notice is-failed">
            {t.panelOffline}
            <Link href={`/app/partidas/${shell.id}`} className="btn btn-ghost" style={{ marginTop: 8, display: "inline-flex" }}>{t.openCuaderno}</Link>
          </p>
        )}
        {formError && (
          <p role="alert" className="mono" style={{ fontSize: "0.75rem", color: "var(--accent-text, var(--accent-deep))", margin: "0 0 10px" }}>{formError}</p>
        )}
        {concluded && (
          <div style={{ marginBottom: 8 }}>
            <div>
              <div className="mono" style={{ fontSize: "0.8rem" }}>{t.concluded} · 100%</div>
              {completedAt && (
                <div className="kicker" style={{ color: "var(--steel)" }}>
                  {t.concludedOn} {formatRecordTime(new Date(completedAt), lang)}
                </div>
              )}
            </div>
          </div>
        )}
        {preview && preview.registros.length === 0 && <p className="text-steel" style={{ fontSize: "0.88rem" }}>{t.noEntries}</p>}
        {preview?.registros.map((r) => (
          <div key={r.id} className="panel-entry">
            {r.firstImageUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={r.firstImageUrl} alt="" className="panel-thumb" />
            )}
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="mono text-steel" style={{ fontSize: "0.75rem", display: "flex", gap: 7, flexWrap: "wrap", marginBottom: 4 }}>
                {r.category && <span style={{ textTransform: "uppercase" }}>{t.categories[r.category] ?? r.category}</span>}
                {r.locationLabel && <span><Pin size={11} style={{ verticalAlign: -2, marginRight: 3 }} />{r.locationLabel}</span>}
                <span>{formatRecordTime(new Date(r.serverCreatedAt), lang)}</span>
                {r.authorName && <span>{r.authorName}</span>}
              </div>
              {r.text && <p style={{ fontSize: "0.88rem", margin: 0 }}>{r.text}</p>}
            </div>
          </div>
        ))}
        {showEdit && !concluded && (
          <>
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
                key={`progress-${shell.id}-${progressPct}`}
                className="input"
              />
              <button type="submit" className="btn btn-ghost" disabled={busy}>{t.save}</button>
            </form>
          </>
        )}
        {preview && showSignatures && (
          <section className="panel-signatures" aria-label={t.signatures}>
            <h3 className="kicker">{t.signatures}</h3>
            {preview.signatures.length === 0 && (
              <>
                <p className="text-steel">{t.noSignatures}</p>
                {/* Every concluded partida needs a signature: the way to it stays in plain sight. */}
                <Link href={`/app/partidas/${shell.id}#firma`} className="btn btn-accent partida-detail-action">{t.sign}</Link>
              </>
            )}
            {preview.signatures.map((s) => (
              <p key={s.id} className="panel-signature">
                {signatureCaption(s.signerName, s.signerRole, new Date(s.signedAt), lang)}
              </p>
            ))}
          </section>
        )}
    </div>
  );
}
