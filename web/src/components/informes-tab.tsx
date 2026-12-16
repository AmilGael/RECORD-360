"use client";
import { useActionState, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { InformeStatus } from "@prisma/client";
import type { Dict, Lang } from "@/i18n/dictionaries";
import { createInforme, retryInforme, type InformeResult } from "@/app/actions/informes";
import { ActionForm } from "@/components/action-form";
import { EmptyState } from "@/components/empty-state";
import { LocaleDateInput } from "@/components/locale-date-input";
import { SubmitButton } from "@/components/submit-button";
import { DownloadLink } from "@/components/download-link";
import { AlertTriangle, CheckCircle, Download, FileText, RotateCw, Sparkles } from "@/components/icons";
import { CustomSelect } from "@/components/ui/select";
import { RadioCardGroup } from "@/components/ui/segmented-control";
import { INFORME_JOB_TIMEOUT_MS } from "@/lib/informes/timeout";

type InformeRow = {
  id: string;
  brief: string;
  createdAt: string;
  requesterName: string;
  scopeLabel: string;
  archetypeLabel: string;
  status: InformeStatus;
  errorMessage: string | null;
  startedAt: number;
  canRetry: boolean;
};
type Option = { id: string; name: string };
type T = Dict["informes"];

const ARCHETYPE_OPTIONS = ["OWNER", "SENIOR_MANAGEMENT", "PERSONAL_FEEDBACK"] as const;
const MAX_BRIEF_LEN = 2000;

export function InformesHistory({
  informes,
  t,
  now,
  downloadError,
  emptyHint,
}: {
  informes: InformeRow[];
  t: T;
  now: number;
  downloadError: string;
  emptyHint?: string;
}) {
  const router = useRouter();
  const deadline = informes.reduce(
    (next, job) =>
      job.status === "PENDING" || job.status === "QUEUED"
        ? Math.min(next, job.startedAt + INFORME_JOB_TIMEOUT_MS)
        : next,
    Infinity,
  );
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

  if (informes.length === 0) {
    return (
      <EmptyState
        icon={<FileText size={20} />}
        title={t.empty}
        hint={emptyHint ?? t.hint}
        action={null}
      />
    );
  }

  return (
    <div className="repo-list">
      {informes.map((job) => (
        <InformeHistoryRow
          key={job.id}
          job={job}
          t={t}
          clock={Math.max(now, clock)}
          downloadError={downloadError}
        />
      ))}
    </div>
  );
}

export function InformesTab({
  projectId,
  segments,
  partidas,
  informes,
  t,
  archetypes,
  ui,
  now,
  lang,
  hasCompanySeal = true,
  isAdmin = false,
  history,
  downloadError,
}: {
  projectId: string;
  segments: Option[];
  partidas: Option[];
  informes: InformeRow[];
  t: T;
  archetypes: Dict["archetypes"];
  ui: Pick<Dict["ui"], "archetypeDesc" | "noResults" | "historyHeading">;
  now: number;
  lang: Lang;
  history?: ReactNode;
  /** Server-computed for every role. Without a seal neither AI generation nor
   * PDF export is permitted, preventing persisted-but-unexportable informes. */
  hasCompanySeal?: boolean;
  /** ADMIN can upload the seal, so the missing-seal notice links them to Settings. */
  isAdmin?: boolean;
  /** Localized by the server page: client components don't import dictionaries. */
  downloadError: string;
}) {
  const noSealNotice = isAdmin ? (
    <>
      {t.noSealAdminNotice}{" "}
      <Link href="/app/settings#empresa" className="underline font-semibold text-[var(--accent-text)]">
        {t.goToSettings}
      </Link>
    </>
  ) : (
    t.noSealNotice
  );
  const [state, formAction, pending] = useActionState<InformeResult | null, FormData>(createInforme, null);
  const formRef = useRef<HTMLFormElement>(null);
  const [brief, setBrief] = useState("");
  const [archetype, setArchetype] = useState<string>("");
  const [scopeRef, setScopeRef] = useState(`project:${projectId}`);

  useEffect(() => {
    if (!state?.ok) return;
    formRef.current?.reset();
    setBrief("");
    setArchetype("");
    setScopeRef(`project:${projectId}`);
  }, [state, projectId]);

  const briefId = useId();
  const scopeId = useId();
  const fromId = useId();
  const toId = useId();

  const archetypeLabels: Record<(typeof ARCHETYPE_OPTIONS)[number], string> = {
    OWNER: archetypes.owner,
    SENIOR_MANAGEMENT: archetypes.senior,
    PERSONAL_FEEDBACK: archetypes.personal,
  };

  const scopeOptions = useMemo(
    () => [
      { value: `project:${projectId}`, label: t.scopeProject },
      ...segments.map((s) => ({
        value: `segment:${s.id}`,
        label: s.name,
        meta: t.scopeSegment,
      })),
      ...partidas.map((p) => ({
        value: `partida:${p.id}`,
        label: p.name,
        meta: t.scopePartida,
      })),
    ],
    [projectId, segments, partidas, t.scopeProject, t.scopeSegment, t.scopePartida],
  );

  return (
    <div className="tab-stage flex flex-col gap-6">
      <div className="informes-grid">
        {/* AI generator */}
        <ActionForm ref={formRef} onAction={formAction} pending={pending} className="informes-card flex flex-col gap-4">
          <input type="hidden" name="projectId" value={projectId} />

          <div>
            <h2 className="flex items-center gap-2">
              <Sparkles size={16} className="text-[var(--accent-text)] shrink-0" />
              <span>{t.title}</span>
            </h2>
            <p className="informes-card-desc m-0">{t.hint}</p>
          </div>

          <div className="form-group">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={briefId} className="form-label">
                {t.brief}
              </label>
              <span className="mono text-xs text-[var(--steel)] tabular" aria-live="polite">
                {brief.length} / {MAX_BRIEF_LEN}
              </span>
            </div>
            <textarea
              id={briefId}
              name="brief"
              required
              maxLength={MAX_BRIEF_LEN}
              rows={3}
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              placeholder={t.briefPlaceholder}
              className="input w-full"
            />
          </div>

          {/* WS7: audience archetype — required, no preselect. Materially changes
              the AI prompt's structure/emphasis (see lib/informes/prompt.ts). */}
          <div className="form-group">
            <div className="form-label">{archetypes.label}</div>
            <RadioCardGroup
              name="archetype"
              columns={3}
              required
              ariaLabel={archetypes.label}
              value={archetype}
              onChange={setArchetype}
              options={ARCHETYPE_OPTIONS.map((a) => ({
                value: a,
                title: archetypeLabels[a],
                description: ui.archetypeDesc[a],
              }))}
            />
          </div>

          <div className="informes-fields-row m-0">
            <div className="form-group">
              <label htmlFor={scopeId} className="form-label">
                {t.scope}
              </label>
              <CustomSelect
                id={scopeId}
                name="scopeRef"
                value={scopeRef}
                onChange={setScopeRef}
                options={scopeOptions}
                searchable={scopeOptions.length > 6}
                searchPlaceholder={t.scope}
                emptyText={ui.noResults}
                ariaLabel={t.scope}
              />
            </div>

            <div className="form-group">
              <label htmlFor={fromId} className="form-label">
                {t.from}
              </label>
              <LocaleDateInput id={fromId} name="from" lang={lang} className="input w-full" />
            </div>

            <div className="form-group">
              <label htmlFor={toId} className="form-label">
                {t.to}
              </label>
              <LocaleDateInput id={toId} name="to" lang={lang} className="input w-full" />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <SubmitButton className="btn btn-accent" disabled={!hasCompanySeal}>
              <Sparkles size={14} />
              <span>{pending ? t.generating : t.generate}</span>
            </SubmitButton>
            {!hasCompanySeal && (
              <p role="note" className="text-xs text-[var(--steel)] m-0 flex items-center gap-1.5 flex-1 min-w-[200px]">
                <AlertTriangle size={14} className="text-[var(--brass)] shrink-0" />
                <span>{noSealNotice}</span>
              </p>
            )}
          </div>

          {/* While generating: reassure that leaving the page is safe — the
              server finishes on its own and a notification announces the result. */}
          {pending && (
            <p role="status" className="mono text-steel text-xs m-0">
              {t.backgroundNote}
            </p>
          )}
          {!pending && state?.ok && state.status !== "READY" && (
            <p role="status" className="mono text-steel text-xs m-0">
              {t.alreadyGenerating}
            </p>
          )}
          {state && !state.ok && (
            <p role="alert" className="form-error m-0">
              {state.missingFirma ? (
                <>
                  {t.missingFirma}{" "}
                  <Link href="/app/settings#firma" className="underline font-semibold text-[var(--accent-text)]">
                    {t.goToSettings}
                  </Link>
                </>
              ) : state.missingSeal ? (
                noSealNotice
              ) : (
                state.error
              )}
            </p>
          )}
        </ActionForm>

        {/* Deterministic period report (no AI) */}
        <section className="informes-card flex flex-col gap-3">
          <div>
            <h2 className="flex items-center gap-2">
              <FileText size={16} className="text-[var(--steel)] shrink-0" />
              <span>{t.reportSection}</span>
            </h2>
            <p className="informes-card-desc m-0">{t.reportHint}</p>
          </div>
          <DownloadLink
            href={`/api/projects/${projectId}/report`}
            errorMessage={downloadError}
            className="btn btn-ghost w-full justify-center no-underline"
          >
            <Download size={14} />
            <span>{t.downloadReport}</span>
          </DownloadLink>
          {!hasCompanySeal && (
            <p className="text-xs text-[var(--steel)] m-0" role="note">
              {noSealNotice}
            </p>
          )}
        </section>
      </div>

      <section className="informes-history flex flex-col gap-3">
        {history ?? (
          <>
            <h2 className="h-md m-0">{ui.historyHeading}</h2>
            <InformesHistory
              informes={informes}
              t={t}
              now={now}
              downloadError={downloadError}
              emptyHint={t.hint}
            />
          </>
        )}
      </section>
    </div>
  );
}

function InformeHistoryRow({
  job,
  t,
  clock,
  downloadError,
}: {
  job: InformeRow;
  t: T;
  clock: number;
  downloadError: string;
}) {
  const [state, action, pending] = useActionState(retryInforme, null);
  const elapsed = Math.floor(Math.max(0, clock - job.startedAt) / 1_000);
  const minutes = Math.floor(elapsed / 60);
  const seconds = String(elapsed % 60).padStart(2, "0");

  const statusText = {
    QUEUED: t.statusQueued,
    PENDING:
      clock - job.startedAt >= INFORME_JOB_TIMEOUT_MS
        ? t.statusChecking
        : `${t.statusGenerating} · ${minutes}:${seconds}`,
    READY: t.statusReady,
    FAILED: t.statusFailed,
  }[job.status];

  const isRunning = job.status === "QUEUED" || job.status === "PENDING";
  const badgeClass =
    job.status === "READY"
      ? "is-ready"
      : job.status === "FAILED"
        ? "is-failed"
        : "is-generating";

  return (
    <article className="cr-row flex-wrap justify-between items-center">
      <div className="cr-main flex flex-col gap-1 min-w-[200px]">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`state-badge ${badgeClass}`}>
            {isRunning && <span className="spinner" aria-hidden="true" />}
            {job.status === "READY" && <CheckCircle size={12} />}
            {job.status === "FAILED" && <AlertTriangle size={12} />}
            <span className="tabular">{statusText}</span>
          </span>
          <span className="cr-meta m-0">
            {job.scopeLabel} · {job.archetypeLabel}
          </span>
        </div>

        <span className="cr-title informes-brief-clamp">{job.brief}</span>

        <span className="cr-meta m-0">
          {t.requestedBy} {job.requesterName} · {job.createdAt}
        </span>

        {job.status === "FAILED" && job.errorMessage && (
          <span className="cr-meta m-0 text-[var(--accent-text)]">{job.errorMessage}</span>
        )}

        {state && !state.ok && (
          <span role="alert" className="cr-meta m-0 text-[var(--accent-text)]">
            {state.missingFirma ? (
              <>
                {t.missingFirma}{" "}
                <Link href="/app/settings#firma" className="underline text-[var(--accent-text)]">
                  {t.goToSettings}
                </Link>
              </>
            ) : (
              state.error
            )}
          </span>
        )}
        {state?.ok && state.notice && (
          <span role="status" className="cr-meta m-0">
            {state.notice}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {job.status === "READY" && (
          <DownloadLink
            href={`/api/informes/${job.id}/pdf`}
            errorMessage={downloadError}
            className="btn btn-ghost btn-sm no-underline"
          >
            <Download size={14} />
            <span>{t.downloadPdf}</span>
          </DownloadLink>
        )}
        {job.canRetry && (
          <form action={action}>
            <input type="hidden" name="informeId" value={job.id} />
            <SubmitButton className="btn btn-ghost btn-sm">
              <RotateCw size={14} />
              <span>{pending ? t.statusGenerating : t.retry}</span>
            </SubmitButton>
          </form>
        )}
      </div>
    </article>
  );
}
