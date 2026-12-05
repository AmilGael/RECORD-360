"use client";
import { useActionState, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { InformeStatus } from "@prisma/client";
import type { Dict, Lang } from "@/i18n/dictionaries";
import { createInforme, retryInforme, type InformeResult } from "@/app/actions/informes";
import { LocaleDateInput } from "@/components/locale-date-input";
import { SubmitButton } from "@/components/submit-button";
import { FileText } from "@/components/icons";
import { INFORME_JOB_TIMEOUT_MS } from "@/lib/informes/timeout";

type InformeRow = {
  id: string; brief: string; createdAt: string; requesterName: string; scopeLabel: string; archetypeLabel: string;
  status: InformeStatus; errorMessage: string | null; startedAt: number; canRetry: boolean;
};
type Option = { id: string; name: string };
type T = Dict["informes"];

const ARCHETYPE_OPTIONS = ["OWNER", "SENIOR_MANAGEMENT", "PERSONAL_FEEDBACK"] as const;

export function InformesHistory({ informes, t, now }: { informes: InformeRow[]; t: T; now: number }) {
  const router = useRouter();
  const deadline = informes.reduce((next, job) => (
    job.status === "PENDING" || job.status === "QUEUED"
      ? Math.min(next, job.startedAt + INFORME_JOB_TIMEOUT_MS)
      : next
  ), Infinity);
  const [clock, setClock] = useState(now);
  useEffect(() => {
    if (!Number.isFinite(deadline)) return;
    const receivedAt = performance.now();
    const tick = window.setInterval(() => setClock(now + performance.now() - receivedAt), 1_000);
    const poll = window.setInterval(() => router.refresh(), 10_000);
    const timeout = window.setTimeout(() => router.refresh(), Math.max(0, deadline - now));
    return () => {
      window.clearInterval(tick);
      window.clearInterval(poll);
      window.clearTimeout(timeout);
    };
  }, [deadline, now, router]);

  return (
    <div className="repo-list">
      {informes.length === 0 && <div className="repo-list-empty">{t.empty}</div>}
      {informes.map((job) => (
        <InformeHistoryRow key={job.id} job={job} t={t} clock={Math.max(now, clock)} />
      ))}
    </div>
  );
}

export function InformesTab({ projectId, segments, partidas, informes, t, archetypes, now, lang, hasCompanySeal = true, history }: {
  projectId: string;
  segments: Option[];
  partidas: Option[];
  informes: InformeRow[];
  t: T;
  archetypes: Dict["archetypes"];
  now: number;
  lang: Lang;
  history?: ReactNode;
  /** Server-computed for every role. Without a seal neither AI generation nor
   * PDF export is permitted, preventing persisted-but-unexportable informes. */
  hasCompanySeal?: boolean;
}) {
  const [state, formAction, pending] = useActionState<InformeResult | null, FormData>(createInforme, null);

  const archetypeLabels: Record<(typeof ARCHETYPE_OPTIONS)[number], string> = {
    OWNER: archetypes.owner, SENIOR_MANAGEMENT: archetypes.senior, PERSONAL_FEEDBACK: archetypes.personal,
  };

  return (
    <div style={{ marginTop: 16, display: "grid", gap: 20 }}>
      {/* Deterministic period report (no AI) */}
      <div className="card" style={{ padding: 16 }}>
        <div className="form-label" style={{ marginBottom: 4 }}>{t.reportSection}</div>
        <p className="mono text-steel" style={{ fontSize: "0.75rem", margin: "0 0 10px" }}>{t.reportHint}</p>
        <a href={`/api/projects/${projectId}/report`} className="btn btn-ghost" style={{ fontSize: "0.8rem", textDecoration: "none" }}>
          <FileText size={12} style={{ verticalAlign: -1, marginRight: 5 }} />{t.downloadReport}
        </a>
        {!hasCompanySeal && (
          <p className="mono text-steel" role="note" style={{ fontSize: "0.75rem", margin: "10px 0 0" }}>{t.noSealNotice}</p>
        )}
      </div>

      {/* AI generator */}
      <form action={formAction} className="card" style={{ padding: 16 }}>
        <div className="form-label" style={{ marginBottom: 4 }}>{t.title}</div>
        <p className="mono text-steel" style={{ fontSize: "0.75rem", margin: "0 0 10px" }}>{t.hint}</p>
        <input type="hidden" name="projectId" value={projectId} />
        <label className="form-label" style={{ display: "block", marginBottom: 10 }}>
          {t.brief}
          <textarea name="brief" required maxLength={2000} rows={3} placeholder={t.briefPlaceholder} className="input" style={{ display: "block", width: "100%", marginTop: 4, resize: "vertical" }} />
        </label>
        {/* WS7: audience archetype — required, no preselect. Materially changes
            the AI prompt's structure/emphasis (see lib/informes/prompt.ts). */}
        <div className="form-group" style={{ marginBottom: 12 }}>
          <label className="form-label">{archetypes.label}</label>
          <div className="invite-grid audience-grid" style={{ marginTop: 6 }}>
            {ARCHETYPE_OPTIONS.map((a) => (
              <label key={a} className="role-option">
                <input type="radio" name="archetype" value={a} required />
                <div className="role-label">{archetypeLabels[a]}</div>
              </label>
            ))}
          </div>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end", marginBottom: 12 }}>
          <label className="form-label">
            {t.scope}
            <select name="scopeRef" defaultValue={`project:${projectId}`} className="input" style={{ display: "block", marginTop: 4 }}>
              <option value={`project:${projectId}`}>{t.scopeProject}</option>
              {segments.map((s) => <option key={s.id} value={`segment:${s.id}`}>{t.scopeSegment}: {s.name}</option>)}
              {partidas.map((p) => <option key={p.id} value={`partida:${p.id}`}>{t.scopePartida}: {p.name}</option>)}
            </select>
          </label>
          <div className="form-label">
            <label htmlFor="informe-from">{t.from}</label>
            <LocaleDateInput id="informe-from" name="from" lang={lang} className="input" style={{ display: "block", marginTop: 4 }} />
          </div>
          <div className="form-label">
            <label htmlFor="informe-to">{t.to}</label>
            <LocaleDateInput id="informe-to" name="to" lang={lang} className="input" style={{ display: "block", marginTop: 4 }} />
          </div>
          <SubmitButton className="btn btn-accent" disabled={!hasCompanySeal}>{pending ? t.generating : t.generate}</SubmitButton>
        </div>
        {/* While generating: reassure that leaving the page is safe — the
            server finishes on its own and a notification announces the result. */}
        {pending && (
          <p role="status" className="mono text-steel" style={{ fontSize: "0.75rem", margin: 0 }}>{t.backgroundNote}</p>
        )}
        {!pending && state?.ok && state.status !== "READY" && (
          <p role="status" className="mono text-steel" style={{ fontSize: "0.75rem", margin: 0 }}>{t.alreadyGenerating}</p>
        )}
        {state && !state.ok && (
          <p role="alert" style={{ background: "color-mix(in srgb, var(--accent) 8%, transparent)", border: "1px solid var(--accent)", color: "var(--accent-text, var(--accent-deep))", padding: "8px 11px", borderRadius: "var(--radius-sm)", fontSize: "0.84rem" }}>
            {state.missingFirma ? (
              <>{t.missingFirma} <Link href="/app/admin" style={{ color: "var(--accent-text, var(--accent-deep))" }}>{t.goToEquipo}</Link></>
            ) : state.missingSeal ? (
              t.noSealNotice
            ) : state.error}
          </p>
        )}
      </form>

      <div className="informes-history">
        {history ?? <InformesHistory informes={informes} t={t} now={now} />}
      </div>
    </div>
  );
}

function InformeHistoryRow({ job, t, clock }: { job: InformeRow; t: T; clock: number }) {
  const [state, action, pending] = useActionState(retryInforme, null);
  const elapsed = Math.floor(Math.max(0, clock - job.startedAt) / 1_000);
  const minutes = Math.floor(elapsed / 60);
  const seconds = String(elapsed % 60).padStart(2, "0");
  const status = {
    QUEUED: t.statusQueued,
    PENDING: clock - job.startedAt >= INFORME_JOB_TIMEOUT_MS ? t.statusChecking : `${t.statusGenerating} · ${minutes}:${seconds}`,
    READY: t.statusReady,
    FAILED: t.statusFailed,
  }[job.status];

  return (
    <div className="cr-row" style={{ flexWrap: "wrap", justifyContent: "space-between" }}>
      <div className="cr-main" style={{ flexBasis: 190 }}>
        <span className="cr-title">{job.brief.length > 90 ? `${job.brief.slice(0, 90)}…` : job.brief}</span>
        <span className="cr-meta">{job.scopeLabel} · {job.archetypeLabel} · {t.requestedBy} {job.requesterName} · {job.createdAt}</span>
        <span className="cr-meta">
          <strong>{status}</strong>
          {job.status === "FAILED" && job.errorMessage && <> · {job.errorMessage}</>}
        </span>
        {state && !state.ok && (
          <span role="alert" className="cr-meta" style={{ color: "var(--accent-text, var(--accent-deep))" }}>
            {state.missingFirma ? <>{t.missingFirma} <Link href="/app/admin">{t.goToEquipo}</Link></> : state.error}
          </span>
        )}
        {state?.ok && state.notice && (
          <span role="status" className="cr-meta">{state.notice}</span>
        )}
      </div>
      {job.status === "READY" && (
        <a href={`/api/informes/${job.id}/pdf`} download className="btn btn-ghost">
          {t.downloadPdf}
        </a>
      )}
      {job.canRetry && (
        <form action={action}>
          <input type="hidden" name="informeId" value={job.id} />
          <SubmitButton className="btn btn-ghost">{pending ? t.statusGenerating : t.retry}</SubmitButton>
        </form>
      )}
    </div>
  );
}
