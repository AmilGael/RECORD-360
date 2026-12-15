"use server";
import { headers } from "next/headers";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { mailer, sendBestEffort } from "@/lib/email";
import { newAccessRequestEmail, accountActivationEmail } from "@/lib/email/templates";
import { rateLimit, clientIp } from "@/lib/auth/rate-limit";
import { createActivationToken, activationUrl } from "@/lib/auth/tokens";
import { requireSuperAdmin } from "@/lib/auth/operator";
import { parseEmail } from "@/lib/auth/email";
import { writeAudit } from "@/lib/audit/log";
import { Prisma, Role } from "@prisma/client";
import { userText } from "@/lib/errors/form-result";
import { UserError } from "@/lib/errors/user-error";
import { resolveAppUrl } from "@/lib/app-url";

export type RequestAccessState = { status: "idle" | "sent" | "error"; message?: string };

const NEUTRAL: RequestAccessState = { status: "sent" };
const WINDOW_MS = 60 * 60_000;
const MAX_PER_IP = 10;

function reviewUrl(): string | undefined {
  const base = resolveAppUrl();
  return base ? `${base}/app/operator/access-requests` : undefined;
}

function cleanSingleLine(raw: unknown): string {
  return String(raw ?? "")
    .replace(/\p{Cf}/gu, "")
    .replace(/[\p{Cc}\s]+/gu, " ")
    .trim();
}

function cleanMultiLine(raw: unknown): string {
  return String(raw ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\p{Cf}]/gu, "")
    .trim();
}

export async function requestAccess(_prev: RequestAccessState, formData: FormData): Promise<RequestAccessState> {
  const ip = clientIp(await headers());
  if (await rateLimit(`request:${ip}`, MAX_PER_IP, WINDOW_MS)) {
    return { status: "error", message: await userText("tooManyAttempts") };
  }

  // Honeypot: real users never fill this hidden field.
  if (String(formData.get("company_site") ?? "").trim() !== "") return NEUTRAL;

  const businessName = cleanSingleLine(formData.get("business"));
  const contactName = cleanSingleLine(formData.get("name"));
  const rawEmail = String(formData.get("email") ?? "");
  const phone = cleanSingleLine(formData.get("phone"));
  const website = cleanSingleLine(formData.get("website")) || null;
  const message = cleanMultiLine(formData.get("message")) || null;

  if (!businessName || !contactName || !rawEmail.trim() || !phone) {
    return { status: "error", message: await userText("accessFieldsRequired") };
  }

  if (businessName.length > 120) {
    return { status: "error", message: await userText("businessNameTooLong") };
  }
  if (contactName.length > 120) {
    return { status: "error", message: await userText("userNameTooLong") };
  }
  let email: string;
  try {
    email = parseEmail(rawEmail);
  } catch (err) {
    if (err instanceof UserError) {
      return { status: "error", message: await userText(err.key) };
    }
    throw err;
  }
  if (phone.length > 30) {
    return { status: "error", message: await userText("phoneTooLong") };
  }
  if (website && website.length > 200) {
    return { status: "error", message: await userText("websiteTooLong") };
  }
  if (message && message.length > 2000) {
    return { status: "error", message: await userText("messageTooLong") };
  }

  // Enumeration-safe: if the email already has an account or a pending request,
  // show the same neutral screen and create no duplicate.
  const [existingUser, existingRequest] = await Promise.all([
    prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true } }),
    prisma.accessRequest.findFirst({ where: { email, status: "PENDING" }, select: { id: true } }),
  ]);
  if (existingUser || existingRequest) return NEUTRAL;

  await prisma.accessRequest.create({
    data: { businessName, contactName, email, phone, website, message },
  });

  // Notify operators AFTER the response is sent: keeps the response fast (so the
  // existing-vs-new branches return at comparable latency — no enumeration timing
  // oracle) and ensures a lookup/send failure can never reject the user's request.
  after(async () => {
    try {
      const operators = await prisma.user.findMany({
        where: { role: Role.SUPERADMIN, disabledAt: null },
        select: { email: true },
      });
      await Promise.all(
        operators.map((op) =>
          sendBestEffort(newAccessRequestEmail(op.email, { businessName, contactName, email, phone, website, message }, reviewUrl())),
        ),
      );
    } catch (err) {
      console.error("[access] operator notification failed:", err);
    }
  });

  return NEUTRAL;
}

const OPERATOR_PATH = "/app/operator/access-requests";

export async function approveRequest(formData: FormData): Promise<void> {
  const operator = await requireSuperAdmin();
  const requestId = String(formData.get("requestId"));

  let createdOutcome: { email: string; contactName: string; rawToken: string } | null = null;
  try {
    createdOutcome = await prisma.$transaction(async (tx) => {
      const req = await tx.accessRequest.findUnique({ where: { id: requestId } });
      if (!req || req.status !== "PENDING") return null;

      const now = new Date();
      const claimed = await tx.accessRequest.updateMany({
        where: { id: req.id, status: "PENDING" },
        data: { status: "APPROVED", reviewedById: operator.id, reviewedAt: now },
      });
      if (claimed.count === 0) return null; // lost race

      // If the email already has an account, resolve the request without creating a duplicate.
      const existing = await tx.user.findFirst({
        where: { email: { equals: req.email, mode: "insensitive" } },
        select: { id: true, companyId: true },
      });
      if (existing) {
        await writeAudit(tx, {
          companyId: existing.companyId,
          actorId: operator.id,
          action: "access_request.approved_existing",
          targetType: "AccessRequest",
          targetId: req.id,
          summary: `Solicitud de acceso resuelta (cuenta existente): ${req.businessName} (${req.email})`,
        });
        return null;
      }

      const company = await tx.company.create({ data: { name: req.businessName } });
      const created = await tx.user.create({
        data: { email: req.email, name: req.contactName, role: Role.ADMIN, companyId: company.id },
      });
      await tx.accessRequest.update({
        where: { id: req.id },
        data: { createdCompanyId: company.id, createdUserId: created.id },
      });
      const rawToken = await createActivationToken(created.id, now, tx);
      await writeAudit(tx, {
        companyId: company.id,
        actorId: operator.id,
        action: "access_request.approved",
        targetType: "Company",
        targetId: company.id,
        summary: `Solicitud de acceso aprobada para ${req.businessName} (${req.email})`,
      });
      return { email: req.email, contactName: req.contactName, rawToken };
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      // Another flow concurrently created an account for this email; resolve cleanly as APPROVED.
      await prisma.$transaction(async (tx) => {
        const req = await tx.accessRequest.findUnique({ where: { id: requestId } });
        if (!req || req.status !== "PENDING") return;
        const claimed = await tx.accessRequest.updateMany({
          where: { id: req.id, status: "PENDING" },
          data: { status: "APPROVED", reviewedById: operator.id, reviewedAt: new Date() },
        });
        if (claimed.count === 0) return;
        const existing = await tx.user.findFirst({
          where: { email: { equals: req.email, mode: "insensitive" } },
          select: { companyId: true },
        });
        await writeAudit(tx, {
          companyId: existing?.companyId ?? operator.companyId,
          actorId: operator.id,
          action: "access_request.approved_existing",
          targetType: "AccessRequest",
          targetId: req.id,
          summary: `Solicitud de acceso resuelta (cuenta existente): ${req.businessName} (${req.email})`,
        });
      });
    } else {
      throw err;
    }
  }

  if (createdOutcome) {
    await mailer.send(
      accountActivationEmail(createdOutcome.email, createdOutcome.contactName, activationUrl(createdOutcome.rawToken)),
    );
  }
  revalidatePath(OPERATOR_PATH);
}

export async function rejectRequest(formData: FormData): Promise<void> {
  const operator = await requireSuperAdmin();
  const requestId = String(formData.get("requestId"));
  await prisma.$transaction(async (tx) => {
    const req = await tx.accessRequest.findUnique({ where: { id: requestId } });
    if (!req || req.status !== "PENDING") return;
    const claimed = await tx.accessRequest.updateMany({
      where: { id: req.id, status: "PENDING" },
      data: { status: "REJECTED", reviewedById: operator.id, reviewedAt: new Date() },
    });
    if (claimed.count === 0) return;
    await writeAudit(tx, {
      companyId: operator.companyId,
      actorId: operator.id,
      action: "access_request.rejected",
      targetType: "AccessRequest",
      targetId: req.id,
      summary: `Solicitud de acceso rechazada: ${req.businessName} (${req.email})`,
    });
  });
  revalidatePath(OPERATOR_PATH);
}

/** Re-mint + re-send the activation link for an approved request whose user is still unactivated. */
export async function resendActivation(formData: FormData): Promise<void> {
  await requireSuperAdmin();
  const requestId = String(formData.get("requestId"));
  const req = await prisma.accessRequest.findUnique({ where: { id: requestId } });
  if (!req || req.status !== "APPROVED" || !req.createdUserId) { revalidatePath(OPERATOR_PATH); return; }
  const user = await prisma.user.findUnique({ where: { id: req.createdUserId } });
  if (!user || user.emailVerifiedAt) { revalidatePath(OPERATOR_PATH); return; } // already activated
  const raw = await createActivationToken(user.id);
  await mailer.send(accountActivationEmail(user.email, user.name, activationUrl(raw)));
  revalidatePath(OPERATOR_PATH);
}
