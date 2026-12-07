import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { generateRegistrationCode } from "../src/lib/project/registration-code";
import { dictionaries } from "../src/i18n/dictionaries";
import { test, expect } from "./helpers/guards";
import { setLang, setTheme } from "./helpers/prefs";
import { assertNoHorizontalOverflow } from "./helpers/watch";
import { assertLocalDatabase } from "./setup/carga-load";

// R-09: only unfinished work carries the "more than 14 days" tag.

const prisma = new PrismaClient();
test.afterAll(() => prisma.$disconnect());

for (const lang of ["es", "en"] as const) {
  for (const theme of ["dark", "light"] as const) {
    test(`a concluded partida never shows the aging tag (${lang}, ${theme})`, async ({ page, baseURL }, info) => {
      expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
      assertLocalDatabase();
      const t = dictionaries[lang];
      const width = info.project.name === "phone" ? 390 : 1440;
      await page.setViewportSize({ width, height: 900 });
      await setLang(page, lang);
      await setTheme(page, theme);

      const stamp = `${lang}-${theme}-${width}-${Date.now()}`;
      const password = "aging-e2e-1234";
      const company = await prisma.company.create({ data: { name: `Aging ${stamp}` } });
      const user = await prisma.user.create({
        data: { companyId: company.id, email: `aging-${stamp}@e2e.local`, name: "Aging", role: "ADMIN", emailVerifiedAt: new Date(), passwordHash: await bcrypt.hash(password, 4) },
      });
      const project = await prisma.project.create({ data: { companyId: company.id, name: "Obra antigua", registrationCode: generateRegistrationCode() } });
      const old = new Date(Date.now() - 20 * 86_400_000);
      const add = async (segmentId: string, name: string, completedAt: Date | null) => {
        const partida = await prisma.partida.create({
          data: { projectId: project.id, segmentId, name, completedAt, progressPct: completedAt ? 100 : 40 },
        });
        await prisma.registro.create({
          data: { partidaId: partida.id, authorId: user.id, text: "viejo", serverCreatedAt: old, prevHash: `${stamp}-${name}`, hash: "abcdef0123456789" },
        });
      };
      try {
        const mixed = await prisma.segment.create({ data: { projectId: project.id, name: "Mixto", position: 0 } });
        const done = await prisma.segment.create({ data: { projectId: project.id, name: "Terminado", position: 1 } });
        await add(mixed.id, "Abierta", null);
        await add(mixed.id, "Concluida", old);
        await add(done.id, "Entregada", old);

        await page.goto("/login");
        await page.getByLabel(t.login.email, { exact: true }).fill(user.email);
        await page.getByLabel(t.login.password, { exact: true }).fill(password);
        await page.getByRole("button", { name: t.login.submit }).click();
        await page.waitForURL((url) => url.pathname.startsWith("/app"));

        await page.goto(`/app/projects/${project.id}?block=${mixed.id}`);
        await page.waitForLoadState("networkidle");
        const card = (name: string) => page.locator(".partida-card").filter({ hasText: name });
        await expect(card("Abierta").locator(".aging-mark")).toHaveText(t.project.aging14);
        await expect(card("Concluida").locator(".aging-mark")).toHaveCount(0);
        await expect(card("Concluida")).not.toHaveClass(/is-aging-14/);
        await assertNoHorizontalOverflow(page, "bloque with a concluded partida");
        await page.screenshot({ animations: "disabled", fullPage: true, path: `e2e/artifacts/r-09/bloque-${lang}-${theme}-${width}.png` });

        await page.goto(`/app/projects/${project.id}/analitica`);
        await page.waitForLoadState("networkidle");
        const plate = (name: string) => page.locator(".analitica-bloque-card").filter({ hasText: name });
        await expect(plate("Mixto").locator(".aging-mark")).toHaveText(t.project.aging14);
        await expect(plate("Terminado").locator(".aging-mark")).toHaveCount(0);
        await assertNoHorizontalOverflow(page, "analitica");
        await page.screenshot({ animations: "disabled", fullPage: true, path: `e2e/artifacts/r-09/analitica-${lang}-${theme}-${width}.png` });
      } finally {
        await prisma.registro.deleteMany({ where: { partida: { projectId: project.id } } });
        await prisma.partida.deleteMany({ where: { projectId: project.id } });
        await prisma.segment.deleteMany({ where: { projectId: project.id } });
        await prisma.project.delete({ where: { id: project.id } });
        await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
        await prisma.company.delete({ where: { id: company.id } }).catch(() => {});
      }
    });
  }
}
