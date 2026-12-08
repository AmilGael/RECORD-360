import Link from "next/link";
import { prisma } from "@/lib/db";
import { auth } from "@/auth";
import { notFound } from "next/navigation";
import { getDict } from "@/i18n/server";
import { formatDate, formatRecordTime } from "@/lib/format/datetime";
import { requestHoldLine } from "@/lib/project/request-hold";
import { projectTabHref } from "@/lib/project/tabs";
import { changeRequesterLine } from "@/lib/cambios/requester";
import { verifyChangeSeal } from "@/lib/cambios/seal";
import { CambioEvidenceGallery, CambioResolutionForm } from "@/components/cambios-create-sheet";
import { AlertCircle, AlertTriangle, ArrowLeft, CheckCircle, ChevronRight, Clock, Pin } from "@/components/icons";
import { SealChip } from "@/components/seal-chip";
import type { Lang } from "@/i18n/dictionaries";
import { projectAccessWhere } from "@/lib/authz/projects";
import type { Role } from "@prisma/client";

export default async function CambioDetail({ params }: { params: Promise<{ id: string; crId: string }> }) {
  const { id, crId } = await params;
  const session = await auth();
  const u = session!.user as { id: string; companyId: string; role: Role };
  const { lang, t } = await getDict();
  const C = t.changes;
  const R = t.requests;

  // A missing id and another tenant's id both render the same 404.
  const cr = await prisma.changeRequest.findFirst({
    where: { id: crId, projectId: id, project: projectAccessWhere(u) },
    include: {
      segments: { include: { segment: { select: { id: true, name: true } } } },
      partidas: { include: { partida: { select: { id: true, name: true } } } },
      attachments: true,
    },
  });
  if (!cr) notFound();

  const [resolver, author] = await Promise.all([
    cr.resolvedById
      ? prisma.user.findFirst({ where: { id: cr.resolvedById, companyId: u.companyId }, select: { name: true } })
      : null,
    prisma.user.findFirst({ where: { id: cr.authorId, companyId: u.companyId }, select: { name: true } }),
  ]);
  const resolverName = resolver?.name ?? null;
  const lat = cr.gpsLat == null ? null : Number(cr.gpsLat);
  const lng = cr.gpsLng == null ? null : Number(cr.gpsLng);
  const requesterLine = changeRequesterLine({
    name: author?.name ?? null,
    lat: lat != null && Number.isFinite(lat) ? lat : null,
    lng: lng != null && Number.isFinite(lng) ? lng : null,
    at: cr.createdAt,
    lang: lang as Lang,
    unknown: C.requesterUnknown,
  });
  const hasPlace = lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng);

  const sealValid =
    cr.status === "INTEGRATED" && cr.seal
      ? verifyChangeSeal({
          seal: cr.seal,
          sealVersion: cr.sealVersion,
          code: cr.code,
          kind: cr.kind,
          severity: cr.severity,
          title: cr.title,
          description: cr.description,
          resolutionNote: cr.resolutionNote,
          costImpact: cr.costImpact == null ? null : String(cr.costImpact),
          daysImpact: cr.daysImpact,
          segmentIds: cr.segments.map((s) => s.segmentId),
          partidaIds: cr.partidas.map((p) => p.partidaId),
          authorId: cr.authorId,
          resolvedById: cr.resolvedById,
          resolvedAt: cr.resolvedAt,
        })
      : false;

  const isManager = u.role === "ADMIN" || u.role === "MANAGER";
  // ADMIN may resolve their own request (small-team reality — single admin who also files requests).
  // MANAGER cannot (4-eyes rule enforced on the server too).
  const canResolve = isManager && cr.status === "OPEN" && (u.role === "ADMIN" || cr.authorId !== u.id);
  const isSelfReviewBlocked = isManager && cr.status === "OPEN" && !canResolve;

  const dot = cr.status === "OPEN" ? "open" : cr.status === "INTEGRATED" ? "merged" : "rej";
  const badgeClass =
    cr.status === "INTEGRATED" ? "is-merged" : cr.status === "REJECTED" ? "is-failed" : "is-generating";

  const stepSubmitted = C.stepSubmitted;
  const stepReview = C.stepReview;
  const stepFinal =
    cr.status === "INTEGRATED"
      ? C.states.INTEGRATED
      : cr.status === "REJECTED"
        ? C.states.REJECTED
        : C.stepResolution;

  const holdText = requestHoldLine(
    {
      status: cr.status,
      resolverName,
      deadlineText: cr.reminderDueAt ? formatDate(cr.reminderDueAt, lang as Lang) : null,
    },
    {
      open: C.holdOpen,
      resolvedBy: C.holdResolved,
      resolvedUnknown: C.holdResolvedUnknown,
      deadline: C.holdDeadline,
      noDeadline: C.holdNoDeadline,
    },
  );

  return (
    <div className="tab-stage cr-detail-wrap mx-auto reveal">
      <Link href={projectTabHref(id, "solicitudes")} className="btn btn-ghost btn-back no-underline">
        <ArrowLeft size={14} />
        <span>{R.tab}</span>
      </Link>

      <div className="cr-detail card">
        <header className="cr-detail-head">
          <span className="mono text-xs tracking-widest font-semibold text-[var(--steel)]">{cr.code}</span>
          <span className={`state-badge ${badgeClass}`}>
            <span className={`pdot ${dot}`} aria-hidden="true" />
            <span>{C.states[cr.status]}</span>
          </span>
        </header>

        <ol className="cr-stepper m-0 list-none" aria-label={C.item}>
          <li className="cr-step is-done">
            <CheckCircle size={14} />
            <span>{stepSubmitted}</span>
          </li>
          <li aria-hidden="true" className="text-[var(--steel)] inline-flex">
            <ChevronRight size={13} />
          </li>
          <li className={`cr-step ${cr.status === "OPEN" ? "is-current" : "is-done"}`}>
            {cr.status === "OPEN" ? <Clock size={14} /> : <CheckCircle size={14} />}
            <span>{stepReview}</span>
          </li>
          <li aria-hidden="true" className="text-[var(--steel)] inline-flex">
            <ChevronRight size={13} />
          </li>
          <li
            className={`cr-step ${
              cr.status === "INTEGRATED"
                ? "is-done"
                : cr.status === "REJECTED"
                  ? "is-rejected"
                  : ""
            }`}
          >
            {cr.status === "INTEGRATED" ? (
              <CheckCircle size={14} />
            ) : cr.status === "REJECTED" ? (
              <AlertTriangle size={14} />
            ) : (
              <Clock size={14} />
            )}
            <span>{stepFinal}</span>
          </li>
        </ol>

        <div className="cr-field">
          <p className="cr-hold m-0">{holdText}</p>
        </div>

        <Field label={R.kindLabel}>{cr.kind === "ALERT" ? R.kindAlert : R.kindChange}</Field>

        <Field label={R.severityLabel}>
          <span className={`severity-chip ${cr.severity === "CRITICAL" ? "is-critical" : "is-important"}`}>
            <span className="severity-dot" aria-hidden="true" />
            {cr.severity === "CRITICAL" ? R.severityCritical : R.severityImportant}
          </span>
        </Field>

        <Field label={C.fieldTitle}>
          <span className="h-md text-base">{cr.title}</span>
        </Field>

        {cr.description && (
          <Field label={C.fieldDescription}>
            <p className="m-0 whitespace-pre-wrap leading-relaxed">{cr.description}</p>
          </Field>
        )}

        <Field label={C.fieldPartidas}>
          <div className="flex flex-wrap gap-1.5">
            {cr.segments.map((s) => (
              <Link key={s.segmentId} href={projectTabHref(id, "partidas", { block: s.segmentId })} className="chip">
                {s.segment.name}
              </Link>
            ))}
            {cr.partidas.map((p) => (
              <Link key={p.partidaId} href={`/app/partidas/${p.partidaId}`} className="chip">
                {p.partida.name}
              </Link>
            ))}
          </div>
        </Field>

        <Field label={C.requester}>
          <span className="inline-flex items-center gap-1.5 flex-wrap">
            {hasPlace && <Pin size={13} className="text-[var(--steel)] shrink-0" />}
            <span>{requesterLine}</span>
          </span>
        </Field>

        {cr.reminderDueAt && (
          <Field label={C.fieldReminder}>{formatRecordTime(cr.reminderDueAt, lang as Lang)}</Field>
        )}

        {cr.attachments.length > 0 && (
          <Field label={C.evidence}>
            <CambioEvidenceGallery
              attachments={cr.attachments.map((a) => ({ id: a.id, url: a.url }))}
              evidenceLabel={C.evidence}
              labels={{
                close: t.sheet.close,
                prev: t.ui.lightboxPrev,
                next: t.ui.lightboxNext,
                open: t.ui.openOriginal,
                download: t.ui.lightboxDownload,
                zoomIn: t.ui.lightboxZoomIn,
                zoomOut: t.ui.lightboxZoomOut,
              }}
            />
          </Field>
        )}

        {cr.status !== "OPEN" && resolverName && (
          <Field label={C.resolvedBy}>{resolverName}</Field>
        )}

        {cr.status === "REJECTED" && (cr.resolutionNote ?? cr.rejectionReason) && (
          <Field label={C.resolutionNote}>{cr.resolutionNote ?? cr.rejectionReason}</Field>
        )}

        {cr.status === "INTEGRATED" && cr.resolutionNote && (
          <Field label={C.resolutionNote}>{cr.resolutionNote}</Field>
        )}

        {cr.status === "INTEGRATED" && cr.seal && (
          <Field label={C.seal}>
            <div className="flex flex-col gap-1">
              {cr.resolvedAt && <span>{formatRecordTime(cr.resolvedAt, lang as Lang)}</span>}
              <SealChip
                app
                label={sealValid ? t.record.sealImmutable : t.partida.verifyBroken}
                hash={cr.seal}
                extra={{ label: C.seal, value: `v${cr.sealVersion}` }}
              />
            </div>
          </Field>
        )}

        {canResolve && (
          <CambioResolutionForm
            changeRequestId={cr.id}
            t={{
              resolutionNoteLabel: t.ui.resolutionNoteLabel,
              resolutionNotePlaceholder: t.ui.resolutionNotePlaceholder,
              integrate: C.integrate,
              reject: C.reject,
              managerOnly: C.managerOnly,
              savedChanges: t.ui.savedChanges,
            }}
          />
        )}

        {isSelfReviewBlocked && (
          <div className="cr-actions">
            <p role="status" className="form-ok m-0 flex items-start gap-2">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <span>{t.ui.selfReviewNotice}</span>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="cr-field">
      <div className="form-label">{label}</div>
      <div className="mt-1 text-sm text-[var(--ink)]">{children}</div>
    </div>
  );
}
