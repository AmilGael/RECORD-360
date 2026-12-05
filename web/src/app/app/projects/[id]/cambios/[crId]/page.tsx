import Link from "next/link";
import { prisma } from "@/lib/db";
import { auth } from "@/auth";
import { notFound } from "next/navigation";
import { getDict } from "@/i18n/server";
import { formatDate, formatRecordTime } from "@/lib/format/datetime";
import { requestHoldLine } from "@/lib/project/request-hold";
import { projectTabHref } from "@/lib/project/tabs";
import { resolveChangeRequestForm } from "@/app/actions/cambios";
import { changeRequesterLine } from "@/lib/cambios/requester";
import { SubmitButton } from "@/components/submit-button";
import { InlineActionForm } from "@/components/inline-action-form";
import { Pin } from "@/components/icons";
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

  const isManager = u.role === "ADMIN" || u.role === "MANAGER";
  // ADMIN may resolve their own request (small-team reality — single admin who also files requests).
  // MANAGER cannot (4-eyes rule enforced on the server too).
  const canResolve = isManager && cr.status === "OPEN" && (u.role === "ADMIN" || cr.authorId !== u.id);
  const dot = cr.status === "OPEN" ? "open" : cr.status === "INTEGRATED" ? "merged" : "rej";

  return (
    <div className="reveal" style={{ maxWidth: 640, margin: "0 auto" }}>
      <div className="cr-detail card" style={{ marginTop: 2 }}>
        <div className="cr-detail-head">
          <span className="mono" style={{ fontSize: "0.75rem", letterSpacing: "0.1em" }}>{cr.code}</span>
          <span className="state-badge" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span className={`pdot ${dot}`} aria-hidden="true" /> {C.states[cr.status]}
          </span>
        </div>
        <p className="cr-hold">{requestHoldLine(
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
        )}</p>
        <Field label={R.kindLabel}>{cr.kind === "ALERT" ? R.kindAlert : R.kindChange}</Field>
        <Field label={R.severityLabel}>
          <span className={`severity-chip ${cr.severity === "CRITICAL" ? "is-critical" : "is-important"}`}>
            {cr.severity === "CRITICAL" ? R.severityCritical : R.severityImportant}
          </span>
        </Field>
        <Field label={C.fieldTitle}><span className="h-md" style={{ fontSize: "1.05rem" }}>{cr.title}</span></Field>
        {cr.description && <Field label={C.fieldDescription}>{cr.description}</Field>}
        <Field label={C.fieldPartidas}>
          {cr.segments.map((s) => (
            <Link key={s.segmentId} href={projectTabHref(id, "partidas", { block: s.segmentId })} className="chip">{s.segment.name}</Link>
          ))}
          {cr.partidas.map((p) => (
            <Link key={p.partidaId} href={`/app/partidas/${p.partidaId}`} className="chip">{p.partida.name}</Link>
          ))}
        </Field>
        <Field label={C.requester}>
          {hasPlace && <Pin size={11} style={{ verticalAlign: -2, marginRight: 3 }} />}
          {requesterLine}
        </Field>
        {cr.reminderDueAt && (
          <Field label={C.fieldReminder}>{formatRecordTime(cr.reminderDueAt, lang as Lang)}</Field>
        )}
        {cr.attachments.length > 0 && (
          <Field label={C.evidence}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))", gap: 8 }}>
              {cr.attachments.map((a, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={a.id} src={a.url} alt={`${C.evidence} ${i + 1}`} style={{ width: "100%", borderRadius: "var(--radius-sm)", display: "block" }} />
              ))}
            </div>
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
          <Field label={C.seal}>{cr.resolvedAt ? formatRecordTime(cr.resolvedAt, lang as Lang) : ""}<SealChip app label={t.record.sealImmutable} hash={cr.seal} /></Field>
        )}
        {canResolve && (
          <div className="cr-actions">
            <InlineActionForm action={resolveChangeRequestForm} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <input type="hidden" name="changeRequestId" value={cr.id} />
              <input type="hidden" name="action" value="INTEGRATE" />
              <label className="form-label" htmlFor="integrate-note">{C.resolutionNote}</label>
              <textarea id="integrate-note" name="resolutionNote" required rows={2} className="input" placeholder={C.resolutionNotePlaceholder} style={{ width: "min(100%, 360px)", resize: "vertical" }} />
              <SubmitButton className="btn" style={{ background: "var(--state-merged)", color: "var(--on-state-merged)" }}>{C.integrate}</SubmitButton>
            </InlineActionForm>
            <InlineActionForm action={resolveChangeRequestForm} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <input type="hidden" name="changeRequestId" value={cr.id} />
              <input type="hidden" name="action" value="REJECT" />
              <label className="form-label" htmlFor="reject-note">{C.resolutionNote}</label>
              <textarea id="reject-note" name="resolutionNote" required rows={2} className="input" placeholder={C.resolutionNotePlaceholder} style={{ width: "min(100%, 360px)", resize: "vertical" }} />
              <SubmitButton className="btn btn-ghost">{C.reject}</SubmitButton>
            </InlineActionForm>
            <span className="mono text-steel" style={{ fontSize: "0.75rem", marginLeft: "auto", alignSelf: "center" }}>{C.managerOnly}</span>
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
      <div style={{ marginTop: 3, fontSize: "0.88rem" }}>{children}</div>
    </div>
  );
}
