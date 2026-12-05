"use server";
import { prisma } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { assembleReportData, type ReportScope } from "@/lib/report/data";
import { buildInformeSystem, buildInformeUserMessage } from "@/lib/informes/prompt";
import { generateInformeContent, INFORME_MODEL } from "@/lib/informes/client";
import { generationErrorKey } from "@/lib/informes/error-text";
import { expireInformes, finishInforme, type InformeOutcome } from "@/lib/informes/lifecycle";
import { INFORME_JOB_TIMEOUT_MS } from "@/lib/informes/timeout";
import { UserError, toUserMessage } from "@/lib/errors/user-error";
import { getDict } from "@/i18n/server";
import { requireFreshSession } from "@/lib/auth/session";
import { projectAccessWhere, type SessionUser } from "@/lib/authz/projects";
import { Prisma, type InformeArchetype, type InformeStatus } from "@prisma/client";
import { ARCHETYPE_VALUES } from "@/lib/informes/archetypes";
import { loadCompanySealPng } from "@/lib/report/seal";
import { parseRangeValue } from "@/lib/report/params";
import { buildInformeIdempotencyKey } from "@/lib/informes/idempotency";
import { projectTabHref } from "@/lib/project/tabs";

export type InformeResult =
  | { ok: true; informeId: string; status: "READY" | "PENDING" | "QUEUED" }
  | { ok: false; error: string; missingFirma?: boolean; missingSeal?: boolean };

type Request = {
  brief: string;
  archetype: InformeArchetype;
  scope: ReportScope;
  from: Date | null;
  to: Date | null;
};

function parseRequest(formData: FormData): Request {
  const brief = String(formData.get("brief") ?? "").trim();
  if (!brief) throw new UserError("informeBriefRequired");
  if (brief.length > 2000) throw new UserError("informeBriefTooLong");

  const archetype = String(formData.get("archetype") ?? "") as InformeArchetype;
  if (!ARCHETYPE_VALUES.includes(archetype)) throw new UserError("informeAudienceRequired");

  const scopeRef = String(formData.get("scopeRef") ?? "");
  const [type, id] = scopeRef ? scopeRef.split(":", 2) : [String(formData.get("scopeType")), String(formData.get("scopeId"))];
  if (!["project", "segment", "partida"].includes(type) || !id) throw new UserError("informeScopeInvalid");

  // Date-only values span the full local day, as in the PDF routes.
  const parseDate = (key: "from" | "to") => {
    const raw = String(formData.get(key) ?? "").trim();
    if (!raw) return null;
    const parsed = parseRangeValue(raw, key);
    if (parsed === "invalid") throw new UserError("informeDateInvalid");
    return parsed;
  };
  return { brief, archetype, scope: { type, id } as ReportScope, from: parseDate("from"), to: parseDate("to") };
}

const attemptSelect = { id: true, status: true, idempotencyKey: true } as const;
type Attempt = { id: string; status: InformeStatus; idempotencyKey: string | null };

async function generate(user: SessionUser, request: Request, previous?: Attempt & { projectId: string }): Promise<InformeResult> {
  // The report is written in the requester's current language, retries included.
  const { lang, t } = await getDict();
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: t.serverErrors.informeNotConfigured };

  const requester = await prisma.user.findFirst({
    where: { id: user.id, companyId: user.companyId },
    select: { signatureKey: true },
  });
  if (!requester) throw new UserError("unauthorized");
  if (!requester.signatureKey) {
    return { ok: false, missingFirma: true, error: t.serverErrors.informeNeedSignature };
  }
  // The PDF needs the actual image, including when its storage key exists.
  if (!(await loadCompanySealPng(user.companyId))) {
    return { ok: false, missingSeal: true, error: t.serverErrors.informeNeedSeal };
  }

  const { brief, archetype, scope, from, to } = request;
  const data = await assembleReportData(user, scope, from, to);
  if (!data || (previous && previous.projectId !== data.project.id)) throw new UserError("unauthorized");

  const projectId = data.project.id;
  const historyPath = projectTabHref(projectId, "informes");
  const requestKey = buildInformeIdempotencyKey({
    requesterId: user.id, projectId, scopeType: scope.type, scopeId: scope.id, archetype, brief, from, to, lang,
  });

  let existing: Attempt | null = previous ?? await prisma.informe.findUnique({ where: { idempotencyKey: requestKey }, select: attemptSelect });
  if (!previous && existing && (existing.status === "PENDING" || existing.status === "QUEUED")) {
    await expireInformes(projectId, user.companyId, t, existing.id);
    existing = await prisma.informe.findUnique({ where: { idempotencyKey: requestKey }, select: attemptSelect });
  }

  const resultFor = (attempt: { id: string; status: InformeStatus }): InformeResult =>
    attempt.status === "FAILED"
      ? { ok: false, error: t.serverErrors.informeFailed }
      : { ok: true, informeId: attempt.id, status: attempt.status };
  if (existing && existing.status !== "FAILED") return resultFor(existing);

  const source = existing;
  let idempotencyKey = source ? source.idempotencyKey : requestKey;
  // A retry in another language answers a different request, so it moves to that
  // request's key, or keeps none when that request already has its own report.
  if (source?.idempotencyKey && source.idempotencyKey !== requestKey) {
    idempotencyKey = (await prisma.informe.count({ where: { idempotencyKey: requestKey } })) ? null : requestKey;
  }
  const dataToCreate = {
    projectId,
    segmentId: scope.type === "segment" ? scope.id : null,
    partidaId: scope.type === "partida" ? scope.id : null,
    requestedById: user.id,
    archetype,
    brief,
    periodFrom: from,
    periodTo: to,
    contentMd: "",
    model: INFORME_MODEL,
    idempotencyKey,
    status: "QUEUED" as const,
  };

  let queued;
  try {
    queued = source
      ? await prisma.$transaction(async (tx) => {
          // The child uniqueness check also handles a repeat click on an old
          // failed row after its request key has moved to a later attempt.
          if (source.idempotencyKey) {
            await tx.informe.updateMany({
              where: { id: source.id, idempotencyKey: source.idempotencyKey },
              data: { idempotencyKey: null },
            });
          }
          return tx.informe.create({ data: { ...dataToCreate, retryOfId: source.id } });
        })
      : await prisma.informe.create({ data: dataToCreate });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const winner = await prisma.informe.findUnique({
        where: source ? { retryOfId: source.id } : { idempotencyKey: requestKey },
        select: attemptSelect,
      });
      if (winner) return resultFor(winner);
    }
    throw e;
  }

  const startedAt = new Date();
  const started = await prisma.informe.updateMany({
    where: { id: queued.id, status: "QUEUED" },
    data: { status: "PENDING", startedAt },
  });
  if (!started.count) return { ok: false, error: t.serverErrors.informeTimedOut };

  // Generation stays in the existing server invocation. If the platform
  // interrupts it, the history read clears the orphan after the deadline.
  let outcome: InformeOutcome;
  try {
    const contentMd = await generateInformeContent(buildInformeSystem(archetype, lang), buildInformeUserMessage(data, brief, lang));
    outcome = { contentMd };
  } catch (error) {
    outcome = { error: generationErrorKey(error) };
  }
  if (Date.now() - startedAt.getTime() >= INFORME_JOB_TIMEOUT_MS) outcome = { error: "informeTimedOut" };

  const finished = await finishInforme(queued, user.companyId, t, outcome);
  revalidatePath(historyPath);
  if (!finished) return { ok: false, error: t.serverErrors.informeTimedOut };
  if ("error" in outcome) return { ok: false, error: t.serverErrors[outcome.error] };
  return { ok: true, informeId: queued.id, status: "READY" };
}

export async function createInforme(_prev: InformeResult | null, formData: FormData): Promise<InformeResult> {
  try {
    // Preserve the configuration-specific error before reading generation inputs.
    if (!process.env.ANTHROPIC_API_KEY) throw new UserError("informeNotConfigured");
    const user = await requireFreshSession();
    return await generate(user, parseRequest(formData));
  } catch (error) {
    const { t } = await getDict();
    return { ok: false, error: toUserMessage(error, t, "createInforme") };
  }
}

export async function retryInforme(_prev: InformeResult | null, formData: FormData): Promise<InformeResult> {
  try {
    const user = await requireFreshSession();
    const previous = await prisma.informe.findFirst({
      where: {
        id: String(formData.get("informeId") ?? ""),
        requestedById: user.id,
        status: "FAILED",
        project: projectAccessWhere(user),
      },
    });
    if (!previous) throw new UserError("unauthorized");
    if (!previous.archetype) throw new UserError("informeAudienceRequired");

    const scope: ReportScope = previous.partidaId ? { type: "partida", id: previous.partidaId }
      : previous.segmentId ? { type: "segment", id: previous.segmentId }
      : { type: "project", id: previous.projectId };
    return await generate(user, {
      scope,
      archetype: previous.archetype,
      brief: previous.brief,
      from: previous.periodFrom,
      to: previous.periodTo,
    }, previous);
  } catch (error) {
    const { t } = await getDict();
    return { ok: false, error: toUserMessage(error, t, "retryInforme") };
  }
}
