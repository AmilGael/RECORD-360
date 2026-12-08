"use server";
import { messageFields } from "@/lib/notifications/messages";
import { prisma } from "@/lib/db";
import { writeAudit } from "@/lib/audit/log";
import { revalidatePath } from "next/cache";
import { NotificationSeverity, Role } from "@prisma/client";
import { parseChangeDescription, parseChangeTitle, parseReminderDueAt, parseResolutionNote, parseRequestGps, parseRequestKind, parseRequestSeverity } from "@/lib/cambios/validate";
import { CHANGE_SEAL_VERSION_V2, computeChangeSealV2 } from "@/lib/cambios/seal";
import { prepareAttachments } from "@/lib/registro/upload";
import { storage } from "@/lib/storage";
import { appendRegistroTx } from "@/lib/registro/append";
import { retryOnConflict } from "@/lib/registro/retry";
import { projectAccessWhere } from "@/lib/authz/projects";
import { notifyEvent, resolveRecipients } from "@/lib/notifications/events";
import { requireFreshSession } from "@/lib/auth/session";
import { toUserMessage, UserError } from "@/lib/errors/user-error";
import { formResult, type FormError } from "@/lib/errors/form-result";
import { getDict } from "@/i18n/server";

const SEVERITY_TO_NOTIFICATION: Record<"IMPORTANT" | "CRITICAL", NotificationSeverity> = {
  IMPORTANT: NotificationSeverity.IMPORTANT,
  CRITICAL: NotificationSeverity.CRITICAL,
};

export type CreateChangeRequestState = { status: "idle" | "success" | "error"; message?: string };

// Phase A finding (WS5): this used to be a plain `(formData) => Promise<void>`
// server action wired to `<form action={...}>` and threw plain Errors on
// validation failure. Next.js masks a thrown server-action error in
// production (only an opaque digest reaches the client) — so every
// validation message written in lib/cambios/validate.ts was invisible to
// real users, who just saw the form silently fail. Converting to the
// useActionState `(prevState, formData) => state` shape (same convention as
// requestAccess in app/actions/access.ts) and catching everything internally
// means the message always reaches the client via rendered state, in dev AND
// prod.
export async function createChangeRequest(_prev: CreateChangeRequestState, formData: FormData): Promise<CreateChangeRequestState> {
  try {
    const user = await requireFreshSession();

    const projectId = String(formData.get("projectId"));
    const project = await prisma.project.findFirst({ where: { id: projectId, ...projectAccessWhere({ id: user.id, companyId: user.companyId, role: user.role }) } });
    if (!project) throw new Error("Forbidden");

    const kind = parseRequestKind(formData.get("kind"));
    const severity = parseRequestSeverity(formData.get("severity"));
    const title = parseChangeTitle(formData.get("title"));
    const description = parseChangeDescription(formData.get("description"));
    const reminderDueAt = parseReminderDueAt(formData.get("reminderDueAt"));
    const { lat: gpsLat, lng: gpsLng } = parseRequestGps(formData.get("gpsLat"), formData.get("gpsLng"));

    const segmentIds = [...new Set(formData.getAll("segmentIds").map(String).filter(Boolean))];
    if (segmentIds.length === 0) throw new UserError("segmentRequired");
    const validSegments = await prisma.segment.findMany({ where: { id: { in: segmentIds }, projectId }, select: { id: true } });
    if (validSegments.length !== segmentIds.length) throw new UserError("invalidBlock");

    const photos = formData.getAll("evidence").filter((f): f is File => f instanceof File);
    const prepared = await prepareAttachments(photos, storage);

    const created = await retryOnConflict(() => prisma.$transaction(async (tx) => {
      const count = await tx.changeRequest.count({ where: { projectId } });
      return tx.changeRequest.create({
        data: {
          projectId, code: `SC-${count + 1}`, kind, severity, title, description, reminderDueAt, costImpact: null, daysImpact: null,
          authorId: user.id!, gpsLat, gpsLng,
          segments: { create: segmentIds.map((id) => ({ segmentId: id })) },
          attachments: { create: prepared.map((a) => ({ url: a.url, sha256: a.sha256, fileType: a.fileType })) },
        },
      });
    }));

    await notifyEvent({
      key: kind === "ALERT" ? "alert.created" : "request.created",
      companyId: user.companyId,
      actorId: user.id,
      projectId,
      severity: SEVERITY_TO_NOTIFICATION[severity],
      ...messageFields(kind === "ALERT" ? "alert.created" : "request.created", { kind, code: created.code, title }),
      link: `/app/projects/${projectId}/cambios/${created.id}`,
    });

    revalidatePath(`/app/projects/${projectId}`);
    revalidatePath("/app/pending");
    // The new solicitud is a Pendientes row. Refresh the layout-hosted badge.
    revalidatePath("/app", "layout");
    return { status: "success" };
  } catch (err) {
    const { t } = await getDict();
    return { status: "error", message: toUserMessage(err, t, "createChangeRequest") };
  }
}

export async function resolveChangeRequest(formData: FormData) {
  const user = await requireFreshSession();
  if (user.role !== Role.ADMIN && user.role !== Role.MANAGER) throw new Error("Forbidden");

  const crId = String(formData.get("changeRequestId"));
  const action = String(formData.get("action"));
  if (action !== "INTEGRATE" && action !== "REJECT") throw new UserError("invalidAction");

  const cr = await prisma.changeRequest.findFirst({
    where: { id: crId, project: { companyId: user.companyId } },
    include: { partidas: { select: { partidaId: true } }, segments: { select: { segmentId: true } } },
  });
  if (!cr) throw new Error("Forbidden");
  if (cr.status !== "OPEN") throw new UserError("changeAlreadyResolved");
  // 4-eyes when possible: a MANAGER cannot close their own solicitud. ADMIN may
  // (small companies often have a single admin who also files requests).
  if (user.role !== Role.ADMIN && cr.authorId === user.id) throw new UserError("cannotResolveOwn");

  const resolutionNote = parseResolutionNote(formData.get("resolutionNote"));

  if (action === "REJECT") {
    const resolvedAt = new Date();
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.changeRequest.updateMany({
        where: { id: cr.id, status: "OPEN" },
        data: { status: "REJECTED", resolvedById: user.id, resolvedAt, rejectionReason: resolutionNote, resolutionNote },
      });
      if (claimed.count === 0) throw new UserError("changeAlreadyResolved");
      await writeAudit(tx, {
        companyId: user.companyId,
        actorId: user.id,
        action: "change_request.rejected",
        targetType: "ChangeRequest",
        targetId: cr.id,
        summary: `Solicitud rechazada ${cr.code}: ${cr.title}`,
        metadata: { projectId: cr.projectId, code: cr.code },
      });
    });
  } else if (action === "INTEGRATE") {
    const segmentIds = cr.segments.map((s) => s.segmentId);
    const markerText = `Solicitud de cambio ${cr.code} integrada: ${cr.title}`;
    const markerPartidaIds = await retryOnConflict(() => prisma.$transaction(async (tx) => {
      const resolvedAt = new Date();
      const claimed = await tx.changeRequest.updateMany({
        where: { id: cr.id, status: "OPEN" },
        data: { status: "INTEGRATED", resolvedById: user.id!, resolvedAt, resolutionNote },
      });
      if (claimed.count === 0) throw new UserError("changeAlreadyResolved");

      const markerPartidas = segmentIds.length
        ? await tx.partida.findMany({
          where: { projectId: cr.projectId, segmentId: { in: segmentIds }, deletedAt: null },
          select: { id: true },
          orderBy: { createdAt: "asc" },
        })
        : cr.partidas.map((p) => ({ id: p.partidaId }));
      const ids = markerPartidas.map((p) => p.id);

      const seal = computeChangeSealV2({
        code: cr.code,
        kind: cr.kind,
        severity: cr.severity,
        title: cr.title,
        description: cr.description,
        resolutionNote,
        costImpact: null,
        daysImpact: null,
        segmentIds,
        partidaIds: ids,
        authorId: cr.authorId,
        resolvedById: user.id,
        resolvedAt,
      });

      await tx.changeRequest.update({
        where: { id: cr.id },
        data: { seal, sealVersion: CHANGE_SEAL_VERSION_V2 },
      });

      if (segmentIds.length && ids.length) {
        await tx.changeRequestPartida.createMany({
          data: ids.map((partidaId) => ({ changeRequestId: cr.id, partidaId })),
          skipDuplicates: true,
        });
      }
      for (const partidaId of ids) {
        await appendRegistroTx(tx, {
          partidaId, authorId: user.id!, category: null, text: markerText,
          progressPct: null, gpsLat: null, gpsLng: null, locationId: null,
          attachments: [], changeRequestId: cr.id,
        });
      }
      await writeAudit(tx, {
        companyId: user.companyId,
        actorId: user.id,
        action: "change_request.integrated",
        targetType: "ChangeRequest",
        targetId: cr.id,
        summary: `Solicitud integrada ${cr.code}: ${cr.title}`,
        metadata: { projectId: cr.projectId, code: cr.code, partidaIds: ids },
      });
      return ids;
    }));
    // The integration appended markers to each affected partida — refresh them.
    for (const partidaId of markerPartidaIds) {
      revalidatePath(`/app/partidas/${partidaId}`);
    }
  } else {
    throw new UserError("invalidAction");
  }

  // WS5: the author must ALWAYS hear about the resolution of their own
  // request, even if a later reassignment dropped them from the project's
  // default stakeholder policy — so they're unioned in explicitly rather
  // than relying solely on resolveRecipients' project-assignment branch.
  const eventKey = action === "INTEGRATE" ? "request.resolved" : "request.rejected";
  const msg = messageFields(eventKey, { kind: cr.kind, code: cr.code, title: cr.title, note: resolutionNote });
  const title = msg.title;
  const stakeholders = await resolveRecipients({
    key: eventKey, companyId: user.companyId, actorId: user.id, projectId: cr.projectId, title,
  });
  const recipientIds = [...new Set([cr.authorId, ...stakeholders])];
  await notifyEvent({
    key: eventKey,
    companyId: user.companyId,
    actorId: user.id,
    projectId: cr.projectId,
    ...msg,
    link: `/app/projects/${cr.projectId}/cambios/${cr.id}`,
    recipientIds,
  });
  revalidatePath(`/app/projects/${cr.projectId}`);
  revalidatePath(`/app/projects/${cr.projectId}/cambios/${cr.id}`);
  // Resolving/rejecting closes an OPEN request, which is one of the two sources
  // behind countPendingItems — refresh the queue and the layout-hosted sidebar
  // badge (layout scope; see revalidateAppShell in app/actions/lifecycle.ts).
  revalidatePath("/app/pending");
  revalidatePath("/app", "layout");
}

export async function resolveChangeRequestForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("resolveChangeRequest", () => resolveChangeRequest(formData));
}
