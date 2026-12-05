import { prisma } from "@/lib/db";
import { auth } from "@/auth";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDict } from "@/i18n/server";
import { LogComposer } from "@/components/log-composer";
import { RecordCard } from "@/components/record-card";
import { PartidaArchiveMenu } from "@/components/partida-archive-menu";
import { PartidaVerifyButton } from "@/components/partida-verify-button";
import { PartidaProgressForm } from "@/components/partida-progress-form";
import { hasCompanyWideAccess, projectAccessWhere } from "@/lib/authz/projects";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { PendingEntries } from "@/components/pending-entries";
import { SignPartidaForm } from "@/components/sign-partida-form";
import { pageWindow } from "@/lib/feed/paginate";
import { SubmitButton } from "@/components/submit-button";
import { concludePartidaForm, reopenPartidaForm } from "@/app/actions/lifecycle";
import { InlineActionForm } from "@/components/inline-action-form";
import type { Role } from "@prisma/client";
import { formatRecordTime } from "@/lib/format/datetime";
import { signatureCaption } from "@/lib/format/role";
import { SealChip } from "@/components/seal-chip";
import { dueDateIso, formatDueDate, isPastDue } from "@/lib/partida/due-date";
import { BackButton } from "@/components/back-button";
import { projectHrefWithParams } from "@/lib/project/space-links";
import { UNGROUPED_FILTER } from "@/lib/project/partida-filter";

export default async function PartidaPage({
  params, searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ correctionOf?: string; replyTo?: string; page?: string }>;
}) {
  const { id } = await params;
  const { correctionOf, replyTo, page: pageParam } = await searchParams;
  const session = await auth();
  const sessionUser = session!.user as { id: string; companyId: string; role: Role };
  const companyId = sessionUser.companyId;
  const isAdmin = hasCompanyWideAccess(sessionUser.role);
  const isOwner = sessionUser.role === "ADMIN"; // Archiving requires ADMIN.
  const { lang, t } = await getDict();
  // Tenant scoping: only return the partida if its project belongs to the caller's company.
  // A missing id and another tenant's id both render the same 404.
  const partida = await prisma.partida.findFirst({
    where: { id, project: projectAccessWhere(sessionUser), deletedAt: null },
    include: {
      project: {
        include: {
          locations: { orderBy: { label: "asc" } },
          assignments: { select: { userId: true } },
        },
      },
      segment: { select: { id: true, name: true, closedAt: true } },
    },
  });
  if (!partida) notFound();
  // Pagination
  const total = await prisma.registro.count({ where: { partidaId: id } });
  const rawPage = parseInt(pageParam ?? "1", 10);
  const PAGE_SIZE = 20;
  const pagination = pageWindow(total, isNaN(rawPage) ? 1 : rawPage, PAGE_SIZE);

  // Fetch current page of registros
  const registros = await prisma.registro.findMany({
    where: { partidaId: id },
    include: { attachments: true, location: true, replyTo: { select: { id: true, text: true, hash: true } } },
    orderBy: [{ serverCreatedAt: "desc" }, { id: "desc" }],
    take: PAGE_SIZE,
    skip: pagination.skip,
  });

  const authorIds = [...new Set(registros.map((r) => r.authorId))];
  const authors = authorIds.length
    ? await prisma.user.findMany({ where: { id: { in: authorIds }, companyId }, select: { id: true, name: true } })
    : [];
  const authorMap = new Map(authors.map((a) => [a.id, a.name]));
  const signatures = await prisma.signature.findMany({ where: { partidaId: id }, orderBy: { signedAt: "desc" } });
  const canEditStructure = isAdmin || partida.project.assignments.some((a) => a.userId === sessionUser.id);
  const locationLabels = partida.project.locations.map((l) => l.label);
  // Look up correction/reply targets via dedicated queries (page-independent).
  const correctionTarget = correctionOf
    ? await prisma.registro.findFirst({ where: { id: correctionOf, partidaId: partida.id } })
    : null;
  const replyTarget = replyTo
    ? await prisma.registro.findFirst({ where: { id: replyTo, partidaId: partida.id } })
    : null;
  const correctionCopy =
    lang === "es"
      ? { notice: "Corrigiendo", cancelLabel: "Cancelar", correct: "Corregir", replyNotice: "Respondiendo a", reply: "Responder" }
      : { notice: "Correcting", cancelLabel: "Cancel", correct: "Correct", replyNotice: "Replying to", reply: "Reply" };
  // The banner names the entry by its time and text; its hash opens from the seal.
  const target = (r: NonNullable<typeof correctionTarget>, notice: string) => ({
    id: r.id,
    label: formatRecordTime(r.serverCreatedAt, lang),
    snippet: r.text ? (r.text.length > 80 ? `${r.text.slice(0, 80)}…` : r.text) : t.record.replyFallback,
    hash: r.hash,
    sealWord: t.record.sealWord,
    notice,
    cancelLabel: correctionCopy.cancelLabel,
  });
  const correction = correctionTarget ? target(correctionTarget, correctionCopy.notice) : null;
  const reply = replyTarget ? target(replyTarget, correctionCopy.replyNotice) : null;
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
  };

  return (
    <div className="partida-detail">
      <BackButton fallbackHref={bloqueHref} labels={{ label: t.nav.back, aria: t.nav.backAria }} />
      <Breadcrumbs
        ariaLabel={t.breadcrumb.aria}
        items={[
          { label: t.nav.sites, href: "/app" },
          { label: partida.project.name, href: `/app/projects/${partida.projectId}` },
          { label: partida.segment?.name ?? t.project.ungrouped, href: bloqueHref },
          { label: partida.name },
        ]}
      />
      <h1 className="h-lg partida-detail-title" style={{ fontSize: "clamp(1.9rem, 4vw, 2.7rem)", margin: "10px 0 4px" }}>{partida.name}</h1>
      <div style={{ marginBottom: 8, display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
        <PartidaVerifyButton
          partidaId={partida.id}
          t={{ verify: t.partida.verify, verifyOk: t.partida.verifyOk, verifyBroken: t.partida.verifyBroken, verifyError: t.partida.verifyError }}
        />
        <a href={`/api/partidas/${partida.id}/report`} className="btn btn-ghost" download>
          {t.exports.partidaPdf}
        </a>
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
          <LogComposer partidaId={partida.id} t={t.composer} gpsCopy={t.gps} syncErrors={syncErrors} locations={locationLabels} correction={correction} reply={reply} lang={lang} />
          <PendingEntries
            partidaId={partida.id}
            t={{ ...t.offlineCapture, syncTitle: t.pendingWork.syncTitle, cancel: t.dash.cancel, errors: syncErrors }}
          />
          {registros.map((r) => (
            <RecordCard
              key={r.id}
              r={r}
              t={{ ...t.record, categories: t.composer.categories, correct: correctionCopy.correct, reply: correctionCopy.reply, capturado: t.offlineCapture.capturado, sellado: t.offlineCapture.sellado }}
              lang={lang}
              authorName={authorMap.get(r.authorId) ?? null}
              correctionHref={`/app/partidas/${partida.id}?correctionOf=${r.id}`}
              replyHref={`/app/partidas/${partida.id}?replyTo=${r.id}`}
            />
          ))}
          {registros.length === 0 && total === 0 && <p className="text-steel">{t.partida.empty}</p>}
          {total > 0 && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                marginTop: 24,
                paddingTop: 16,
                borderTop: "1px solid var(--line)",
                flexWrap: "wrap",
              }}
            >
              {pagination.hasNewer ? (
                <Link
                  href={`/app/partidas/${partida.id}?page=${pagination.page - 1}`}
                  className="btn btn-ghost"
                  style={{ fontSize: "0.82rem", padding: "0.42rem 0.9rem" }}
                >
                  {t.pager.newer}
                </Link>
              ) : (
                <span style={{ minWidth: 80 }} />
              )}
              <span className="kicker" style={{ color: "var(--steel)" }}>
                {t.pager.pageLabel} {pagination.page} {t.pager.ofLabel} {pagination.totalPages}
              </span>
              {pagination.hasOlder ? (
                <Link
                  href={`/app/partidas/${partida.id}?page=${pagination.page + 1}`}
                  className="btn btn-ghost"
                  style={{ fontSize: "0.82rem", padding: "0.42rem 0.9rem" }}
                >
                  {t.pager.older}
                </Link>
              ) : (
                <span style={{ minWidth: 80 }} />
              )}
            </div>
          )}
        </div>
        <aside className="partida-details" aria-label={t.partida.status}>
          <dl className="partida-detail-facts">
            <div>
              <dt className="kicker">{t.partida.status}</dt>
              <dd>{partida.completedAt ? t.lifecycle.concluded : t.partida.inProgress}</dd>
            </div>
            {partida.dueDate && (
              <div>
                <dt className="kicker">{t.pendingWork.dueLabel}</dt>
                <dd className="partida-due">
                  {formatDueDate(dueDateIso(partida.dueDate)!, lang)}
                  {!partida.completedAt && isPastDue(dueDateIso(partida.dueDate)!) && (
                    <span className="pending-status is-overdue">{t.pendingWork.overdue}</span>
                  )}
                </dd>
              </div>
            )}
            <div>
              <dt className="kicker">{t.partida.responsible}</dt>
              <dd>{t.partida.unassigned}</dd>
            </div>
          </dl>
          {partida.completedAt ? (
            <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", marginBottom: 8 }}>
              <div>
                <div className="mono" style={{ fontSize: "0.8rem" }}>{t.partida.progress} 100%</div>
                <div className="kicker" style={{ color: "var(--steel)" }}>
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
            <>
              <PartidaProgressForm partidaId={partida.id} progressPct={partida.progressPct} canEdit={canEditStructure} t={{ progress: t.partida.progress, save: t.project.save }} />
              {canEditStructure && (
                <InlineActionForm action={concludePartidaForm} style={{ marginBottom: 8 }}>
                  <input type="hidden" name="partidaId" value={partida.id} />
                  <SubmitButton className="btn btn-ghost" style={{ padding: "0.3rem 0.7rem", fontSize: "0.75rem" }}>
                    {t.lifecycle.concludePartida}
                  </SubmitButton>
                </InlineActionForm>
              )}
            </>
          )}
          <section id="firma" style={{ marginTop: 16, paddingTop: 16, borderTop: "1px solid var(--line)" }}>
            <h2 className="kicker" style={{ marginBottom: 10 }}>{t.signatures.title}</h2>
            {signatures.length === 0 && <p className="text-steel">{t.signatures.none}</p>}
            {signatures.map((s) => (
              <div key={s.id} style={{ marginBottom: 12, fontSize: "0.9rem" }}>
                <div>{signatureCaption(s.signerName, s.signerRole, s.signedAt, lang)}</div>
                {s.statement && <div className="text-steel" style={{ margin: "2px 0" }}>{s.statement}</div>}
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
              }}
            />
          </section>
        </aside>
      </div>
    </div>
  );
}
