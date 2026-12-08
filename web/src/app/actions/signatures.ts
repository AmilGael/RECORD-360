"use server";
import { prisma } from "@/lib/db";
import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { projectAccessWhere } from "@/lib/authz/projects";
import { computeSignatureSeal } from "@/lib/signatures/seal";
import { lockPartidaLedger } from "@/lib/registro/ledger-lock";
import { requireFreshSession } from "@/lib/auth/session";
import { isRateLimited, rateLimit, rateLimitReset } from "@/lib/auth/rate-limit";
import { toUserMessage, UserError } from "@/lib/errors/user-error";
import { getDict } from "@/i18n/server";

const SIGN_MAX_FAILURES = 5;
const SIGN_WINDOW_MS = 15 * 60_000;
const STATEMENT_MAX_LEN = 1000;

export async function signPartida(formData: FormData): Promise<void> {
  const user = await requireFreshSession();
  const partidaId = String(formData.get("partidaId") ?? "");

  const password = String(formData.get("password") ?? "");
  const statement = String(formData.get("statement") ?? "").trim() || null;
  if (statement && statement.length > STATEMENT_MAX_LEN) {
    throw new UserError("statementTooLong");
  }

  // Verify access and password BEFORE taking the per-partida ledger lock so
  // bcrypt CPU time never blocks concurrent registro appends on the partida.
  // Snapshot whether the partida was still open when the sign attempt started
  // so a concurrent concludePartida during bcrypt never turns a pre-conclusion
  // signature into one that appears to sign off on the conclusion.
  const startedAt = new Date();
  const partidaPrecheck = await prisma.partida.findFirst({
    where: {
      id: partidaId,
      deletedAt: null,
      project: projectAccessWhere({ id: user.id, companyId: user.companyId, role: user.role }),
    },
    select: { id: true, completedAt: true },
  });
  if (!partidaPrecheck) throw new Error("Forbidden");

  const rateLimitKey = `sign:${user.id}`;
  if (await isRateLimited(rateLimitKey, SIGN_MAX_FAILURES, SIGN_WINDOW_MS)) {
    throw new UserError("signTooManyAttempts");
  }

  const preSigner = await prisma.user.findUnique({
    where: { id: user.id },
    select: { passwordHash: true, companyId: true, role: true, disabledAt: true },
  });
  if (!preSigner || preSigner.disabledAt) throw new Error("Unauthorized");
  if (preSigner.companyId !== user.companyId || preSigner.role !== user.role) throw new Error("Forbidden");

  const passwordOk = preSigner.passwordHash ? await bcrypt.compare(password, preSigner.passwordHash) : false;
  if (!passwordOk) {
    const exceeded = await rateLimit(rateLimitKey, SIGN_MAX_FAILURES, SIGN_WINDOW_MS);
    if (exceeded) throw new UserError("signTooManyAttempts");
    throw new UserError("wrongPassword");
  }
  await rateLimitReset(rateLimitKey);

  let signedAt = new Date();
  await prisma.$transaction(async (tx) => {
    await lockPartidaLedger(tx, partidaId);
    const partida = await tx.partida.findFirst({
      where: {
        id: partidaId,
        deletedAt: null,
        project: projectAccessWhere({ id: user.id, companyId: user.companyId, role: user.role }),
      },
      select: { id: true, completedAt: true },
    });
    if (!partida) throw new Error("Forbidden");

    const signerRecord = await tx.user.findUnique({
      where: { id: user.id },
      select: { name: true, role: true, companyId: true, disabledAt: true },
    });
    if (!signerRecord || signerRecord.disabledAt) throw new Error("Unauthorized");
    if (signerRecord.companyId !== user.companyId || signerRecord.role !== user.role) throw new Error("Forbidden");

    const latestRegistro = await tx.registro.findFirst({
      where: { partidaId },
      orderBy: [{ serverCreatedAt: "desc" }, { id: "desc" }],
      select: { hash: true },
    });
    const chainHead = latestRegistro?.hash ?? "";

    const now = new Date();
    signedAt =
      !partidaPrecheck.completedAt && partida.completedAt && now >= partida.completedAt
        ? new Date(Math.min(startedAt.getTime(), partida.completedAt.getTime() - 1))
        : now;
    const seal = computeSignatureSeal({
      partidaId,
      signerId: user.id,
      signerName: signerRecord.name,
      signerRole: signerRecord.role,
      statement,
      chainHead,
      signedAt,
    });

    await tx.signature.create({
      data: {
        companyId: user.companyId,
        partidaId,
        signerId: user.id,
        signerName: signerRecord.name,
        signerRole: signerRecord.role,
        statement,
        chainHead,
        seal,
        signedAt,
      },
    });
  });

  revalidatePath(`/app/partidas/${partidaId}`);
  // A signature clears the Pendientes item and its count in the shared layout.
  revalidatePath("/app/pending");
  revalidatePath("/app", "layout");
}

export type SignResult = { ok: true } | { ok: false; error: string };

/**
 * Form-friendly wrapper around signPartida for useActionState: returns a
 * structured result instead of throwing, so the form can show the error
 * (e.g. wrong password) without wiping the input.
 */
export async function signPartidaAction(_prev: SignResult | null, formData: FormData): Promise<SignResult> {
  try {
    await signPartida(formData);
    return { ok: true };
  } catch (e) {
    const { t } = await getDict();
    return { ok: false, error: toUserMessage(e, t, "signPartida") };
  }
}
