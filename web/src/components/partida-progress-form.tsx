import { updatePartidaProgressForm } from "@/app/actions/partida-progress";
import { SubmitButton } from "@/components/submit-button";
import { InlineActionForm } from "@/components/inline-action-form";

export function PartidaProgressForm({
  partidaId, progressPct, canEdit, t,
}: {
  partidaId: string;
  progressPct: number;
  canEdit: boolean;
  t: { progress: string; save: string; concludeHint?: string };
}) {
  const clamped = Math.min(Math.max(progressPct, 0), 100);
  if (!canEdit) {
    return (
      <div className="grid gap-1.5">
        <div className="mono tabular text-steel text-xs">{t.progress} {clamped}%</div>
        <div className="progress-track" aria-hidden="true">
          <div className={`progress-fill${clamped >= 100 ? " is-done" : ""}`} style={{ width: `${clamped}%` }} />
        </div>
      </div>
    );
  }
  return (
    <div className="grid gap-2">
      <div className="progress-track" aria-hidden="true">
        <div className="progress-fill" style={{ width: `${clamped}%` }} />
      </div>
      <InlineActionForm action={updatePartidaProgressForm} className="progress-edit">
        <input type="hidden" name="partidaId" value={partidaId} />
        <label className="form-label" htmlFor={`progress-${partidaId}`}>{t.progress}</label>
        {/* max 99: reaching 100 requires Concluir (WS4C) — mirrors the server cap
            in updatePartidaProgress so the client can't offer a value the server
            will reject. */}
        <input id={`progress-${partidaId}`} type="number" name="progressPct" min={0} max={99} step={1} defaultValue={Math.min(progressPct, 99)} className="input" />
        <SubmitButton className="btn btn-ghost">{t.save}</SubmitButton>
      </InlineActionForm>
      {t.concludeHint && <p className="text-steel text-xs m-0">{t.concludeHint}</p>}
    </div>
  );
}
