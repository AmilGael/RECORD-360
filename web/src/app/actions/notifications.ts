"use server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { requireFreshSession } from "@/lib/auth/session";
import { laneSql } from "@/lib/work/action-rules";

/** The posted ids; a rolled-up row or a multi-selection sends several. */
function idsFrom(formData: FormData): string[] {
  return formData.getAll("id").map(String).filter(Boolean).slice(0, 1000);
}

function revalidateInbox() {
  revalidatePath("/app/notifications");
  // Layout scope: the unread badge lives in app/app/layout.tsx, shared by every
  // /app route (see revalidateAppShell in app/actions/lifecycle.ts).
  revalidatePath("/app", "layout");
}

export async function markNotificationRead(formData: FormData): Promise<void> {
  const user = await requireFreshSession();
  // Keep the first read time: a second call matches 0 rows and leaves readAt.
  await prisma.notification.updateMany({
    where: { id: { in: idsFrom(formData) }, userId: user.id, readAt: null },
    data: { readAt: new Date() },
  });
  revalidateInbox();
}

/** "Hecho": clears rows from the inbox (and reads them). Nothing is deleted. */
export async function markNotificationsDone(formData: FormData): Promise<void> {
  const user = await requireFreshSession();
  const mine = { id: { in: idsFrom(formData) }, userId: user.id };
  const now = new Date();
  await prisma.$transaction([
    prisma.notification.updateMany({ where: { ...mine, readAt: null }, data: { readAt: now } }),
    prisma.notification.updateMany({ where: { ...mine, doneAt: null }, data: { doneAt: now } }),
  ]);
  revalidateInbox();
}

/** Marks every unread row read, inside one lane when the form names it. */
export async function markAllNotificationsRead(formData?: FormData): Promise<void> {
  const user = await requireFreshSession();
  const lane = formData?.get("lane");
  const inLane = lane === "action" || lane === "activity" ? Prisma.sql`AND ${laneSql(lane)}` : Prisma.empty;
  await prisma.$executeRaw(Prisma.sql`
    UPDATE "Notification" SET "readAt" = (now() AT TIME ZONE 'UTC')
    WHERE "userId" = ${user.id} AND "readAt" IS NULL ${inLane}`);
  revalidateInbox();
}
