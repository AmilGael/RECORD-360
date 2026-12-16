import { prisma } from "@/lib/db";
import { requireFreshSession } from "@/lib/auth/session";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getDict } from "@/i18n/server";
import { LogComposer } from "@/components/log-composer";
import { RecordCard } from "@/components/record-card";
import { PartidaArchiveMenu } from "@/components/partida-archive-menu";
import { PartidaVerifyButton } from "@/components/partida-verify-button";
import { PartidaProgressForm } from "@/components/partida-progress-form";
import { hasCompanyWideAccess } from "@/lib/authz/projects";
import { loadPartida } from "@/lib/partida/load";
import { DownloadLink } from "@/components/download-link";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { PendingEntries } from "@/components/pending-entries";
import { SignPartidaForm } from "@/components/sign-partida-form";
import { pageWindow } from "@/lib/feed/paginate";
import { SubmitButton } from "@/components/submit-button";
import { concludePartidaForm, reopenPartidaForm } from "@/app/actions/lifecycle";
import { InlineActionForm } from "@/components/inline-action-form";
import { formatRecordTime } from "@/lib/format/datetime";
import { signatureCaption } from "@/lib/format/role";
import { SealChip } from "@/components/seal-chip";
import { dueDateIso, formatDueDate, isPastDue } from "@/lib/partida/due-date";
import { BackButton } from "@/components/back-button";
import { projectHrefWithParams } from "@/lib/project/space-links";
import { UNGROUPED_FILTER } from "@/lib/project/partida-filter";
import { ProgressChart } from "@/components/progress-chart";
import { BudgetFacts } from "@/components/budget-facts";
import { getPartidaProgressHistory } from "@/lib/progress/history";
import { displayProgressEntry } from "@/lib/progress/text";

export default async function PartidaPage({
  params, searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ correctionOf?: string; replyTo?: string; page?: string }>;
}) {
  const { id } = await params;
  const { correctionOf, replyTo, page: pageParam } = await searchParams;
  const sessionUser = await requireFreshSession().catch(() => redirect("/login"));
  const companyId = sessionUser.companyId;
  const isAdmin = hasCompanyWideAccess(sessionUser.role);
  const isOwner = sessionUser.role === "ADMIN"; // Archiving requires ADMIN.
  const { lang, t } = await getDict();
  // Tenant scoping: only return the partida if its project belongs to the caller's company.
  // A missing id and another tenant's id both render the same 404, answered by
  // the route layout (same cached row); this check only guards the types.
  const partida = await loadPartida(id, sessionUser.id, companyId, sessionUser.role);
  if (!partida) notFound();
  // Pagination
  const total = await prisma.registro.count({ where: { partidaId: id } });
  const rawPage = parseInt(pageParam ?? "1", 10);
  const PAGE_SIZE = 20;
  const pagination = pageWindow(total, isNaN(rawPage) ? 1 : rawPage, PAGE_SIZE);

  // Fetch current page of registros
  const registros = await prisma.registro.findMany({
    where: { partidaId: id },
    include: { attachments: true, location: true, replyTo: { select: { id: true, text: true, hash: true, category: true, progressPct: true } } },
    orderBy: [{ serverCreatedAt: "desc" }, { id: "desc" }],
    take: PAGE_SIZE,
    skip: pagination.skip,
  });

  const authorIds = [...new Set(registros.map((r) => r.authorId))];
  const authors = authorIds.length
    ? await prisma.user.findMany({ where: { id: { in: authorIds }, companyId }, select: { id: true, name: true } })
    : [];
  const authorMap = new Map(authors.map((a) => [a.id, a.name]));
  const signatures = await prisma.signature.findMany({ where: { partidaId: id, companyId }, orderBy: { signedAt: "desc" } });
  const progressHistory = await getPartidaProgressHistory(
    { id: sessionUser.id, companyId, role: sessionUser.role },
    partida.id,
  );
  const historyCopy = {
    title: t.project.analitica.progressTitle,
    empty: t.project.analitica.progressEmpty,
    since: t.project.analitica.progressSince,
    paceDay: t.project.analitica.paceDay,
    paceWeek: t.project.analitica.paceWeek,
    lastChange: t.project.analitica.lastChange,
    lastChangeOne: t.project.analitica.lastChangeOne,
    lastChangeToday: t.project.analitica.lastChangeToday,
    viewData: t.ui.viewDataTable,
    day: t.project.analitica.paceDayColumn,
    percent: t.project.analitica.pacePercent,
    concluded: t.project.analitica.concludedState,
    paceNone: t.project.analitica.paceNone,
  };
  const canEditStructure = isAdmin || partida.project.assignments.some((a) => a.userId === sessionUser.id);
  const locationLabels = partida.project.locations.map((l) => l.label);
  // Look up correction/reply targets via dedicated queries (page-independent).
  const correctionTarget = correctionOf
    ? await prisma.registro.findFirst({ where: { id: correctionOf, partidaId: partida.id } })
    : null;
  const replyTarget = replyTo
    ? await prisma.registro.findFirst({ where: { id: replyTo, partidaId: partida.id } })
    : null;
  // The banner names the entry by its time and text; its hash opens from the seal.
  const target = (r: NonNullable<typeof correctionTarget>, notice: string) => ({
    id: r.id,
    label: formatRecordTime(r.serverCreatedAt, lang),
    snippet: (() => {
      const shown = displayProgressEntry(r.text, r.category, r.progressPct, t.record.progressEntry);
      if (!shown) return t.record.replyFallback;
      return shown.length > 80 ? `${shown.slice(0, 80)}…` : shown;
    })(),
    hash: r.hash,
    sealWord: t.record.sealWord,
    notice,
    cancelLabel: t.record.cancelLabel,
  });
  const correction = correctionTarget ? target(correctionTarget, t.record.correctingNotice) : null;
  const reply = replyTarget ? target(replyTarget, t.record.replyNotice) : null;
  // The partida's place in its bloque workspace: the Volver fallback and the
  // bloque crumb both land there with this partida selected.
  const bloqueHref = projectHrefWithParams(partida.projectId, {
    block: partida.segment?.id ?? UNGROUPED_FILTER, p: partida.id,
  });
  const syncErrors = {
    session_expired: t.offlineCapture.errorSessionExpired,
    forbidden: t.offlineCapture.errorForbidden,
    generic: t.offlineCapture.errorGeneric,
    reminder_invalid: t.offlineCapture.errorReminderInvalid,
    reminder_future: t.offlineCapture.errorReminderFuture,
    location_too_long: t.offlineCapture.errorLocationTooLong,
    category_invalid: t.offlineCapture.errorCategoryInvalid,
    file_type: t.offlineCapture.errorFileType,
    file_too_big: t.offlineCapture.errorFileTooBig,
    file_too_many: t.offlineCapture.errorFileTooMany,
    file_total: t.offlineCapture.errorFileTotal,
    file_save: t.offlineCapture.errorFileSave,
    correction_target: t.offlineCapture.errorCorrectionTarget,
    reply_target: t.offlineCapture.errorReplyTarget,
    captured_at: t.offlineCapture.errorCapturedAt,
    gps_invalid: t.offlineCapture.errorGpsInvalid,
  };

  return (
    <div className="partida-detail">
      <BackButton fallbackHref={bloqueHref} labels={{ label: t.nav.back, aria: t.nav.backAria }} />
      <Breadcrumbs
        ariaLabel={t.breadcrumb.aria}
        items={[
          { label: t.nav.sites, href: "/app/obras" },
          { label: partida.project.name, href: `/app/projects/${partida.projectId}` },
          { label: partida.segment?.name ?? t.project.ungrouped, href: bloqueHref },
          { label: partida.name },
        ]}
      />
      <h1 className="h-lg partida-detail-title">{partida.name}</h1>
      {partida.budgetDescription && partida.budgetImport && (
        <BudgetFacts
          budget={{
            code: partida.budgetCode ?? "",
            description: partida.budgetDescription,
            unit: partida.budgetUnit ?? "",
            quantity: partida.budgetQuantity?.toString() ?? null,
            source: partida.budgetSource ?? "",
            fileUrl: partida.budgetImport.document.url,
            fileName: partida.budgetImport.document.fileName ?? "",
          }}
          t={t.budget}
        />
      )}
      <div className="partida-detail-actions">
        <PartidaVerifyButton
          partidaId={partida.id}
          t={{
            verify: t.partida.verify,
            verifying: t.ui.verifying,
            verifyOk: t.partida.verifyOk,
            verifyBroken: t.partida.verifyBroken,
            verifyError: t.partida.verifyError,
          }}
        />
        <DownloadLink
          href={`/api/partidas/${partida.id}/report`}
          errorMessage={t.serverErrors.generic}
          className="btn btn-ghost"
        >
          {t.exports.partidaPdf}
        </DownloadLink>
        {isOwner && (
          <div className="partida-detail-more">
            <PartidaArchiveMenu partidaId={partida.id} projectId={partida.projectId} t={{
              more: t.project.moreActions, archive: t.partida.archive, title: t.partida.archiveTitle,
              body: t.partida.archiveBody, typeLabel: t.partida.archiveType, cancel: t.dash.cancel,
            }} />
          </div>
        )}
      </div>
      <div className="partida-detail-grid">
        <div className="partida-timeline">
          <LogComposer partidaId={partida.id} userId={sessionUser.id} t={t.composer} gpsCopy={t.gps} syncErrors={syncErrors} locations={locationLabels} correction={correction} reply={reply} lang={lang} />
          <PendingEntries
            partidaId={partida.id}
            userId={sessionUser.id}
            t={{
              ...t.offlineCapture,
              syncTitle: t.pendingWork.syncTitle,
              cancel: t.dash.cancel,
              errors: syncErrors,
              attachmentCountOne: t.ui.attachmentCountOne,
              attachmentsCount: t.ui.attachmentsCount,
            }}
          />
          {registros.map((r) => (
            <RecordCard
              key={r.id}
              r={r}
              t={{
                ...t.record,
                categories: t.composer.categories,
                correct: t.record.correct,
                reply: t.record.reply,
                capturado: t.offlineCapture.capturado,
                sellado: t.offlineCapture.sellado,
                media: {
                  close: t.sheet.close,
                  prev: t.pager.newer,
                  next: t.pager.older,
                  open: t.ui.openOriginal,
                  download: t.ui.lightboxDownload,
                  zoomIn: t.ui.lightboxZoomIn,
                  zoomOut: t.ui.lightboxZoomOut,
                },
              }}
              lang={lang}
              authorName={authorMap.get(r.authorId) ?? null}
              correctionHref={`/app/partidas/${partida.id}?correctionOf=${r.id}#composer`}
              replyHref={`/app/partidas/${partida.id}?replyTo=${r.id}#composer`}
            />
          ))}
          {registros.length === 0 && total === 0 && <p className="text-steel">{t.partida.empty}</p>}
          {total > 0 && (
            <nav className="notif-pager" aria-label={t.pager.pageLabel}>
              {pagination.hasNewer ? (
                <Link
                  href={`/app/partidas/${partida.id}?page=${pagination.page - 1}`}
                  className="btn btn-ghost btn-sm"
                >
                  {t.pager.newer}
                </Link>
              ) : (
                <span className="notif-pager-spacer" />
              )}
              <span className="kicker text-steel tabular">
                {t.pager.pageLabel} {pagination.page} {t.pager.ofLabel} {pagination.totalPages}
              </span>
              {pagination.hasOlder ? (
                <Link
                  href={`/app/partidas/${partida.id}?page=${pagination.page + 1}`}
                  className="btn btn-ghost btn-sm"
                >
                  {t.pager.older}
                </Link>
              ) : (
                <span className="notif-pager-spacer" />
              )}
            </nav>
          )}
        </div>
        <aside className="partida-details" aria-label={t.partida.status}>
          <section className="partida-detail-card grid gap-4">
            <dl className="partida-detail-facts">
              <div>
                <dt className="kicker">{t.partida.status}</dt>
                <dd className="mt-1">
                  <span className={`state-badge ${partida.completedAt ? "is-concluded" : "is-active"}`}>
                    {partida.completedAt ? t.lifecycle.concluded : t.partida.inProgress}
                  </span>
                </dd>
              </div>
              {partida.dueDate && (
                <div>
                  <dt className="kicker">{t.pendingWork.dueLabel}</dt>
                  <dd className="partida-due">
                    <span>{formatDueDate(dueDateIso(partida.dueDate)!, lang)}</span>
                    {!partida.completedAt && isPastDue(dueDateIso(partida.dueDate)!) && (
                      <span className="pending-status is-overdue">{t.pendingWork.overdue}</span>
                    )}
                  </dd>
                </div>
              )}
            </dl>
            {progressHistory && (
              <ProgressChart
                points={progressHistory.points}
                pace={progressHistory.pace}
                lastChange={progressHistory.lastChange}
                since={progressHistory.since}
                concluded={Boolean(partida.completedAt)}
                lang={lang}
                t={historyCopy}
              />
            )}
            {partida.completedAt ? (
              <div className="grid gap-3 pt-3 border-t border-[var(--line)]">
                <div>
                  <div className="mono tabular text-xs font-semibold mb-1.5">{t.partida.progress} 100%</div>
                  <div className="progress-track" aria-hidden="true">
                    <div className="progress-fill is-done w-full" />
                  </div>
                  <div className="kicker text-steel mt-2">
                    {t.lifecycle.concludedOn} {formatRecordTime(partida.completedAt, lang)}
                  </div>
                </div>
                {canEditStructure && !partida.segment?.closedAt && (
                  <InlineActionForm action={reopenPartidaForm}>
                    <input type="hidden" name="partidaId" value={partida.id} />
                    <SubmitButton className="btn btn-ghost partida-detail-action">
                      {t.lifecycle.reopenPartida}
                    </SubmitButton>
                  </InlineActionForm>
                )}
              </div>
            ) : (
              <div className="grid gap-3 pt-3 border-t border-[var(--line)]">
                <PartidaProgressForm
                  partidaId={partida.id}
                  progressPct={partida.progressPct}
                  canEdit={canEditStructure}
                  t={{ progress: t.partida.progress, save: t.project.save, concludeHint: t.ui.concludeHint }}
                />
                {canEditStructure && (
                  <InlineActionForm action={concludePartidaForm}>
                    <input type="hidden" name="partidaId" value={partida.id} />
                    <SubmitButton className="btn btn-ghost partida-detail-action">
                      {t.lifecycle.concludePartida}
                    </SubmitButton>
                  </InlineActionForm>
                )}
              </div>
            )}
          </section>
          <section id="firma" className="partida-detail-card">
            <h2 className="kicker mb-2.5 mt-0">{t.signatures.title}</h2>
            {signatures.length === 0 && <p className="text-steel text-sm mt-0 mb-3">{t.signatures.none}</p>}
            {signatures.map((s) => (
              <div key={s.id} className="mb-3 text-sm">
                <div className="font-medium">{signatureCaption(s.signerName, s.signerRole, s.signedAt, lang)}</div>
                {s.statement && <div className="text-steel my-1">{s.statement}</div>}
                <SealChip
                  app
                  label={t.signatures.sealLabel}
                  hash={s.seal}
                  extra={{ label: t.signatures.boundTo, value: s.chainHead || t.signatures.emptyLedger }}
                />
              </div>
            ))}
            <SignPartidaForm
              partidaId={partida.id}
              t={{
                sign: t.signatures.sign,
                password: t.signatures.password,
                statement: t.signatures.statement,
                statementPlaceholder: t.signatures.statementPlaceholder,
                signed: t.signatures.signed,
                showPassword: t.ui.showPassword,
                hidePassword: t.ui.hidePassword,
              }}
            />
          </section>
        </aside>
      </div>
    </div>
  );
}
