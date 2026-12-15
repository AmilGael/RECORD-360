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
import { rateLimit } from "@/lib/auth/rate-limit";
import { projectAccessWhere, type SessionUser } from "@/lib/authz/projects";
import { Prisma, type InformeArchetype, type InformeStatus } from "@prisma/client";
import { ARCHETYPE_VALUES } from "@/lib/informes/archetypes";
import { loadCompanySealPng } from "@/lib/report/seal";
import { parseRangeValue } from "@/lib/report/params";
import { buildInformeIdempotencyKey } from "@/lib/informes/idempotency";
import { projectTabHref } from "@/lib/project/tabs";

export type InformeResult =
  | { ok: true; informeId: string; status: "READY" | "PENDING" | "QUEUED"; notice?: string }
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

const INFORME_USER_LIMIT = 10;
const INFORME_USER_WINDOW_MS = 60 * 60 * 1000;
const INFORME_COMPANY_LIMIT = 50;
const INFORME_COMPANY_WINDOW_MS = 24 * 60 * 60 * 1000;

const logMissingKey = () => console.error("[informes] ANTHROPIC_API_KEY is not set");

const attemptSelect = { id: true, status: true } as const;
type Attempt = { id: string; status: InformeStatus };

async function generate(user: SessionUser, request: Request, previous?: Attempt & { projectId: string }): Promise<InformeResult> {
  // The report is written in the requester's current language, retries included.
  const { lang, t } = await getDict();
  if (!process.env.ANTHROPIC_API_KEY) {
    logMissingKey();
    return { ok: false, error: t.serverErrors.informeNotConfigured };
  }

  const requester = await prisma.user.findFirst({
    where: { id: user.id, companyId: user.companyId },
    select: { name: true, signatureKey: true },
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

  // The key names this request, language included. Whoever holds it answers,
  // a retry of an attempt made in another language too.
  const keyed = () => prisma.informe.findUnique({ where: { idempotencyKey: requestKey }, select: attemptSelect });
  let holder = await keyed();
  if (holder && (holder.status === "PENDING" || holder.status === "QUEUED")) {
    await expireInformes(projectId, user.companyId, holder.id);
    holder = await keyed();
  }

  const resultFor = (attempt: { id: string; status: InformeStatus }): InformeResult =>
    attempt.status === "FAILED"
      ? { ok: false, error: t.serverErrors.informeFailed }
      : { ok: true, informeId: attempt.id, status: attempt.status };
  // A retry that finds a live report in this language must say so. The create
  // form already has its own "already generating" line, so it gets no notice.
  const answered = (attempt: { id: string; status: InformeStatus }): InformeResult => {
    const result = resultFor(attempt);
    if (previous && result.ok) return { ...result, notice: t.informes.alreadyHasLanguage };
    return result;
  };
  // A report that is ready or on its way is never generated (and billed) again,
  // and no key moves.
  if (holder && holder.status !== "FAILED") {
    if (previous) {
      revalidatePath(historyPath);
      revalidatePath("/app");
    }
    return answered(holder);
  }

  // Enforce per-user hourly and per-company daily generation caps before
  // creating a new attempt and invoking Anthropic.
  if (await rateLimit(`informe:user:${user.id}`, INFORME_USER_LIMIT, INFORME_USER_WINDOW_MS)) {
    throw new UserError("informeRateLimitedUser");
  }
  if (await rateLimit(`informe:company:${user.companyId}`, INFORME_COMPANY_LIMIT, INFORME_COMPANY_WINDOW_MS)) {
    throw new UserError("informeRateLimitedCompany");
  }

  const source: Attempt | null = previous ?? holder;
  const dataToCreate = {
    projectId,
    segmentId: scope.type === "segment" ? scope.id : null,
    partidaId: scope.type === "partida" ? scope.id : null,
    requestedById: user.id,
    // Kept as they are now, retries included, so a later rename or new firma
    // never changes an informe already issued.
    requesterName: requester.name,
    requesterSignatureKey: requester.signatureKey,
    archetype,
    brief,
    periodFrom: from,
    periodTo: to,
    contentMd: "",
    model: INFORME_MODEL,
    idempotencyKey: requestKey,
    status: "QUEUED" as const,
  };

  let queued;
  try {
    queued = source
      ? await prisma.$transaction(async (tx) => {
          // The key moves to the new attempt: off the attempt being retried,
          // and off a failed one that holds it in the requester's language.
          // The child uniqueness check also handles a repeat click on an old
          // failed row after its request key has moved to a later attempt.
          await tx.informe.updateMany({
            where: { OR: [{ id: source.id }, { idempotencyKey: requestKey, status: "FAILED" }] },
            data: { idempotencyKey: null },
          });
          return tx.informe.create({ data: { ...dataToCreate, retryOfId: source.id } });
        })
      : await prisma.informe.create({ data: dataToCreate });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      // Either another retry of the same attempt won, or somebody else took
      // this request's key in the meantime.
      const child = source
        ? await prisma.informe.findUnique({ where: { retryOfId: source.id }, select: attemptSelect })
        : null;
      const winner = child ?? await keyed();
      if (winner) return answered(winner);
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
    const key = generationErrorKey(error);
    // The screen says only that the generator is unavailable. The cause is here.
    console.error(`[informes] generation failed: ${key}`, error);
    outcome = { error: key };
  }
  if (Date.now() - startedAt.getTime() >= INFORME_JOB_TIMEOUT_MS) outcome = { error: "informeTimedOut" };

  const finished = await finishInforme(queued, user.companyId, outcome);
  revalidatePath(historyPath);
  revalidatePath("/app");
  if (!finished) return { ok: false, error: t.serverErrors.informeTimedOut };
  if ("error" in outcome) return { ok: false, error: t.serverErrors[outcome.error] };
  return { ok: true, informeId: queued.id, status: "READY" };
}

export async function createInforme(_prev: InformeResult | null, formData: FormData): Promise<InformeResult> {
  try {
    // Preserve the configuration-specific error before reading generation inputs.
    if (!process.env.ANTHROPIC_API_KEY) {
      logMissingKey();
      throw new UserError("informeNotConfigured");
    }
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
