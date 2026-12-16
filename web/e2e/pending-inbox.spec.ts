import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { generateRegistrationCode } from "../src/lib/project/registration-code";
import { dictionaries } from "../src/i18n/dictionaries";
import { test, expect } from "./helpers/guards";
import { setLang, setTheme } from "./helpers/prefs";
import { assertNoHorizontalOverflow } from "./helpers/watch";
import { assertLocalDatabase } from "./setup/carga-load";

// R-06: Pendientes shows every open item across obras with its due date and
// status, and says what to do when there is nothing. Uses its own company, so
// the empty state is real and the demo counts never move.

const prisma = new PrismaClient();
test.afterAll(() => prisma.$disconnect());

for (const lang of ["es", "en"] as const) {
  for (const theme of ["dark", "light"] as const) {
    test(`pendientes: empty state, then status and due date per item (${lang}, ${theme})`, async ({ page, baseURL }, info) => {
      expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
      assertLocalDatabase();
      const t = dictionaries[lang];
      const P = t.pendingWork;
      const width = info.project.name === "phone" ? 390 : 1440;
      await page.setViewportSize({ width, height: 900 });
      await setLang(page, lang);
      await setTheme(page, theme);

      const stamp = `${lang}-${theme}-${width}-${Date.now()}`;
      const password = "pendientes-e2e-1234";
      const company = await prisma.company.create({ data: { name: `Pend ${stamp}` } });
      const user = await prisma.user.create({
        data: { companyId: company.id, email: `pend-${stamp}@e2e.local`, name: "Pend", role: "ADMIN", emailVerifiedAt: new Date(), passwordHash: await bcrypt.hash(password, 4) },
      });
      const project = await prisma.project.create({
        data: { companyId: company.id, name: `Obra pendientes ${stamp}`, registrationCode: generateRegistrationCode() },
      });
      try {
        await page.goto("/login");
        await page.getByLabel(t.login.email, { exact: true }).fill(user.email);
        await page.getByLabel(t.login.password, { exact: true }).fill(password);
        await page.getByRole("button", { name: t.login.submit }).click();
        await page.waitForURL((url) => url.pathname.startsWith("/app"));

        await page.goto("/app/pending");
        await page.waitForLoadState("networkidle");
        const empty = page.locator(".empty-state");
        await expect(empty).toContainText(P.empty);
        await expect(empty).toContainText(P.emptyHint);
        await expect(empty.getByRole("link")).toHaveCount(1);
        await expect(empty.getByRole("link", { name: P.emptyAction })).toHaveAttribute("href", "/app/obras");
        await assertNoHorizontalOverflow(page, "pending empty");
        await page.screenshot({ animations: "disabled", fullPage: true, path: `e2e/artifacts/r-06/empty-${lang}-${theme}-${width}.png` });

        const base = { projectId: project.id, authorId: user.id };
        await prisma.changeRequest.create({ data: { ...base, code: "SC-1", title: "Sin fecha", severity: "IMPORTANT" } });
        await prisma.changeRequest.create({
          data: { ...base, code: "SC-2", title: "Con fecha pasada", severity: "CRITICAL", reminderDueAt: new Date(Date.now() - 86_400_000) },
        });

        await page.reload();
        await page.waitForLoadState("networkidle");
        const late = page.locator(".inbox-row").filter({ hasText: "SC-2" });
        await expect(late.locator(".pending-status")).toHaveText(P.overdue);
        await expect(late).toContainText(`${P.dueLabel}:`);
        const undated = page.locator(".inbox-row").filter({ hasText: "SC-1" });
        await expect(undated.locator(".pending-status")).toHaveText(P.open);
        await expect(undated).toContainText(P.noDueDate);
        await assertNoHorizontalOverflow(page, "pending list");
        await page.screenshot({ animations: "disabled", fullPage: true, path: `e2e/artifacts/r-06/list-${lang}-${theme}-${width}.png` });

        // The filters stay; a filter that matches nothing offers to clear itself.
        await page.goto("/app/pending?kind=reminder");
        await page.waitForLoadState("networkidle");
        await expect(empty).toContainText(P.noResults);
        await expect(empty.getByRole("link", { name: P.clear })).toHaveAttribute("href", "/app/pending");

        // Pendientes sits first of the two inboxes in the sidebar.
        const openMenu = page.getByRole("button", { name: t.sidebar.openMenu });
        if (await openMenu.isVisible()) await openMenu.click();
        const hrefs = await page.locator("a.sidebar-link").evaluateAll((els) => els.map((el) => el.getAttribute("href")));
        expect(hrefs.indexOf("/app/pending")).toBeLessThan(hrefs.indexOf("/app/notifications"));
      } finally {
        await prisma.changeRequest.deleteMany({ where: { projectId: project.id } });
        await prisma.project.delete({ where: { id: project.id } });
        await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
        await prisma.company.delete({ where: { id: company.id } }).catch(() => {});
      }
    });
  }
}
