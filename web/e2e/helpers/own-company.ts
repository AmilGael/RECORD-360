import bcrypt from "bcryptjs";
import type { Page } from "@playwright/test";
import type { PrismaClient } from "@prisma/client";
import { generateRegistrationCode } from "../../src/lib/project/registration-code";
import { dictionaries, type Lang } from "../../src/i18n/dictionaries";

// A throwaway company with one admin and one obra, so counts are known and the
// demo data never moves. Local databases only (callers assert that).
export async function createOwnCompany(prisma: PrismaClient, stamp: string) {
  const password = "own-company-e2e-1234";
  const company = await prisma.company.create({ data: { name: `E2E ${stamp}` } });
  const user = await prisma.user.create({
    data: {
      companyId: company.id, email: `own-${stamp}@e2e.local`, name: "Dueña E2E", role: "ADMIN",
      emailVerifiedAt: new Date(), passwordHash: await bcrypt.hash(password, 4),
    },
  });
  const project = await prisma.project.create({
    data: { companyId: company.id, name: `Obra ${stamp}`, registrationCode: generateRegistrationCode() },
  });

  async function login(page: Page, lang: Lang) {
    const t = dictionaries[lang];
    await page.goto("/login");
    await page.getByLabel(t.login.email, { exact: true }).fill(user.email);
    await page.getByLabel(t.login.password, { exact: true }).fill(password);
    await page.getByRole("button", { name: t.login.submit }).click();
    await page.waitForURL((url) => url.pathname.startsWith("/app"));
  }

  async function remove() {
    const partida = { projectId: project.id };
    await prisma.signature.deleteMany({ where: { partida } });
    await prisma.registro.deleteMany({ where: { partida } });
    await prisma.changeRequest.deleteMany({ where: { projectId: project.id } });
    await prisma.informe.deleteMany({ where: { projectId: project.id } });
    await prisma.partida.deleteMany({ where: partida });
    await prisma.segment.deleteMany({ where: { projectId: project.id } });
    await prisma.notification.deleteMany({ where: { companyId: company.id } });
    await prisma.project.delete({ where: { id: project.id } });
    await prisma.user.delete({ where: { id: user.id } });
    await prisma.company.delete({ where: { id: company.id } });
  }

  return { company, user, project, password, login, remove };
}
