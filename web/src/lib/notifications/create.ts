import type { NotificationSeverity, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

export type NewNotification = {
  companyId: string;
  userId: string;
  type: string;
  eventKey?: string | null;
  severity?: NotificationSeverity | null;
  projectId?: string | null;
  title: string;
  body?: string | null;
  messageKey?: string | null;
  messageParams?: Prisma.InputJsonValue;
  link?: string | null;
};

export async function createNotifications(items: NewNotification[], db: Pick<Prisma.TransactionClient, "notification"> = prisma): Promise<void> {
  if (items.length === 0) return;
  await db.notification.createMany({ data: items });
}
