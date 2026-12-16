import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { generateRegistrationCode } from "../src/lib/project/registration-code";
import { dictionaries } from "../src/i18n/dictionaries";
import { test, expect } from "./helpers/guards";
import { setLang, setTheme } from "./helpers/prefs";
import { assertNoHorizontalOverflow } from "./helpers/watch";
import { assertLocalDatabase } from "./setup/carga-load";

// R-07: the obras count appears once, and each card shows one risk signal
// instead of a hash. Uses its own company so the counts are known.

const prisma = new PrismaClient();
test.afterAll(() => prisma.$disconnect());

for (const lang of ["es", "en"] as const) {
  for (const theme of ["dark", "light"] as const) {
    test(`home counts once and flags the risk per obra (${lang}, ${theme})`, async ({ page, baseURL }, info) => {
      expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
      assertLocalDatabase();
      const t = dictionaries[lang];
      const D = t.dash;
      const width = info.project.name === "phone" ? 390 : 1440;
      await page.setViewportSize({ width, height: 900 });
      await setLang(page, lang);
      await setTheme(page, theme);

      const stamp = `${lang}-${theme}-${width}-${Date.now()}`;
      const password = "obras-e2e-1234";
      const company = await prisma.company.create({ data: { name: `Home ${stamp}` } });
      const user = await prisma.user.create({
        data: { companyId: company.id, email: `home-${stamp}@e2e.local`, name: "Home", role: "ADMIN", emailVerifiedAt: new Date(), passwordHash: await bcrypt.hash(password, 4) },
      });
      const obra = (name: string) => prisma.project.create({ data: { companyId: company.id, name, registrationCode: generateRegistrationCode() } });
      const urgent = await obra("Obra crítica");
      const stalled = await obra("Obra detenida");
      const calm = await obra("Obra tranquila");
      const late = await obra("Obra atrasada");
      const ids = [urgent.id, stalled.id, calm.id, late.id];
      const old = new Date(Date.now() - 20 * 86_400_000);
      const hash = "abcdef0123456789";
      try {
        await prisma.changeRequest.create({ data: { projectId: urgent.id, code: "SC-1", title: "Urgente", severity: "CRITICAL", authorId: user.id } });
        // Three open partidas and one concluded, all silent for 20 days.
        for (let i = 0; i < 4; i++) {
          const partida = await prisma.partida.create({ data: { projectId: stalled.id, name: `P${i}`, completedAt: i === 3 ? old : null } });
          await prisma.registro.create({ data: { partidaId: partida.id, authorId: user.id, text: "viejo", serverCreatedAt: old, prevHash: `${stamp}-${i}`, hash } });
        }

        // One open partida past its date counts as Pendientes counts it; a
        // concluded one with the same date does not.
        const dueDate = new Date("2026-01-15T00:00:00.000Z");
        await prisma.partida.create({ data: { projectId: late.id, name: "Atrasada", dueDate } });
        await prisma.partida.create({ data: { projectId: late.id, name: "Lista", dueDate, completedAt: old } });

        await page.goto("/login");
        await page.getByLabel(t.login.email, { exact: true }).fill(user.email);
        await page.getByLabel(t.login.password, { exact: true }).fill(password);
        await page.getByRole("button", { name: t.login.submit }).click();
        await page.waitForURL((url) => url.pathname.startsWith("/app"));
        await page.goto("/app/obras");
        await page.waitForLoadState("networkidle");

        // The page head counts the obras once; no archived obras, so no archived part.
        const main = page.locator(".page-head .page-count-pill");
        await expect(main).toHaveText(new RegExp(`^4 ${D.tabActive.toLowerCase()}$`));
        await expect(page.locator(".dash-metric-card")).toHaveCount(0);
        await expect(page.locator(".sidebar-stat")).toHaveCount(0);

        const card = (name: string) => page.locator(".project-card").filter({ hasText: name });
        await expect(card("Obra crítica").locator(".project-risk")).toHaveText(D.riskCriticalOne);
        await expect(card("Obra detenida").locator(".project-risk")).toHaveText(D.riskStaleMany.replace("{count}", "3"));
        await expect(card("Obra tranquila").locator(".project-risk")).toHaveCount(0);
        await expect(card("Obra atrasada").locator(".project-risk")).toHaveText(D.riskOverdueOne);
        await expect(card("Obra detenida")).not.toContainText(hash.slice(0, 7));
        await assertNoHorizontalOverflow(page, "home");
        await page.screenshot({ animations: "disabled", fullPage: true, path: `e2e/artifacts/r-07/home-${lang}-${theme}-${width}.png` });

        // The table view is still one click away.
        // It is the Tabla segment of the Vista switch, beside Tarjetas.
        await page.getByRole("navigation", { name: t.ui.viewSwitch, exact: true }).getByRole("link", { name: t.ui.tableView, exact: true }).click();
        await expect(page).toHaveURL(/\/app\/obras\?view=activas/);
        await expect(page.getByRole("heading", { level: 1, name: D.tableTitleActive })).toBeVisible();
      } finally {
        await prisma.registro.deleteMany({ where: { partida: { projectId: { in: ids } } } });
        await prisma.partida.deleteMany({ where: { projectId: { in: ids } } });
        await prisma.changeRequest.deleteMany({ where: { projectId: { in: ids } } });
        await prisma.project.deleteMany({ where: { id: { in: ids } } });
        await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
        await prisma.company.delete({ where: { id: company.id } }).catch(() => {});
      }
    });
  }
}
