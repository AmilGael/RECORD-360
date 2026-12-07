import { PrismaClient } from "@prisma/client";
import { dictionaries } from "../src/i18n/dictionaries";
import { test, expect } from "./helpers/guards";
import { createOwnCompany } from "./helpers/own-company";
import { setLang, setTheme } from "./helpers/prefs";
import { assertNoHorizontalOverflow } from "./helpers/watch";
import { escapeRe } from "./helpers/partida";
import { assertLocalDatabase } from "./setup/carga-load";

// R-05: "Requiere acción" and "Actividad". Uses its own company and user so
// the demo inbox and the other specs running beside it never move its counts.

const prisma = new PrismaClient();
test.afterAll(() => prisma.$disconnect());

for (const lang of ["es", "en"] as const) {
  for (const theme of ["dark", "light"] as const) {
    test(`the critical item tops the action lane and completions roll up (${lang}, ${theme})`, async ({ page, baseURL }, info) => {
      expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
      assertLocalDatabase();
      const t = dictionaries[lang];
      const N = t.notifications;
      const width = info.project.name === "phone" ? 390 : 1440;
      await page.setViewportSize({ width, height: 900 });
      await setLang(page, lang);
      await setTheme(page, theme);

      // Its own company and admin: the other variants of this spec run beside
      // it, and a shared inbox would move its counts.
      const own = await createOwnCompany(prisma, `lanes-${lang}-${theme}-${width}-${Date.now()}`);
      const admin = own.user;
      const mine = { userId: admin.id, companyId: admin.companyId };
      const project = own.project;
      try {
        const segment = await prisma.segment.create({ data: { projectId: project.id, name: "Oficina de Mantenimiento" } });
        const cr = await prisma.changeRequest.create({
          data: { projectId: project.id, code: "SC-2", title: "Se debe rehacer la orden", severity: "CRITICAL", authorId: admin.id },
        });
        const base = { ...mine, projectId: project.id };
        const done: string[] = [];
        for (let i = 1; i <= 4; i++) {
          const partida = await prisma.partida.create({ data: { projectId: project.id, segmentId: segment.id, name: `Mueble ${i}` } });
          done.push(partida.id);
        }
        await prisma.notification.createMany({
          data: [
            { ...base, type: "request.created", eventKey: "request.created", severity: "CRITICAL", title: "SC-2: se debe rehacer la orden", link: `/app/projects/${project.id}/cambios/${cr.id}`, createdAt: new Date(Date.now() - 86_400_000) },
            { ...base, type: "informe.failed", eventKey: "informe.failed", severity: "IMPORTANT", title: "Informe fallido de prueba" },
            ...done.map((id, i) => ({ ...base, type: "partida.completed", eventKey: "partida.completed", severity: "SUCCESS" as const, title: `Partida concluida: Mueble ${i + 1}`, link: `/app/partidas/${id}` })),
          ],
        });

        await own.login(page, lang);
        await page.goto("/app/notifications");
        await page.waitForLoadState("networkidle");
        const lanes = page.getByRole("navigation", { name: N.lanesLabel });
        await expect(lanes.locator('[aria-current="page"]')).toHaveText(`${N.laneAction}2`);
        const pinned = page.getByRole("region", { name: new RegExp(`^${escapeRe(N.pinnedSection.split(" (")[0])}`) });
        await expect(pinned.getByRole("link", { name: "SC-2: se debe rehacer la orden" })).toBeVisible();
        await expect(page.locator(".notif-row").first()).toContainText("SC-2");
        await expect(page.getByText("Informe fallido de prueba", { exact: true })).toBeVisible();
        await expect(page.getByText(/Mueble/)).toHaveCount(0);
        // No "no leída" tag on the rows, and no per-row mark-read button.
        await expect(page.locator(".notif-unread-tag")).toHaveCount(0);

        // The sidebar badge counts this lane only: 2, not 6.
        const openMenu = page.getByRole("button", { name: t.sidebar.openMenu });
        const drawerOpened = await openMenu.isVisible();
        if (drawerOpened) await openMenu.click();
        const navLink = page.getByRole("link", { name: new RegExp(`^${escapeRe(t.nav.notifications)}`) });
        await expect(navLink.locator(".sidebar-pill")).toHaveText("2");
        // The open drawer is modal and covers the toggle: its own button closes it.
        if (drawerOpened) {
          await page.locator("#app-drawer").getByRole("button", { name: t.sheet.close, exact: true }).click();
          await expect(page.locator("#app-drawer")).not.toHaveClass(/is-open/);
        }
        await assertNoHorizontalOverflow(page, "action lane");
        await page.screenshot({ animations: "disabled", fullPage: true, path: `e2e/artifacts/r-05/action-${lang}-${theme}-${width}.png` });

        // Select both and mark them read; the pin stays, unresolved.
        await page.getByRole("checkbox", { name: N.select.replace("{title}", "SC-2: se debe rehacer la orden") }).check();
        await page.getByRole("checkbox", { name: N.select.replace("{title}", "Informe fallido de prueba") }).check();
        const toolbar = page.getByRole("toolbar");
        await expect(toolbar).toContainText(N.selectedMany.replace("{count}", "2"));
        await page.screenshot({ animations: "disabled", path: `e2e/artifacts/r-05/selected-${lang}-${theme}-${width}.png` });
        await toolbar.getByRole("button", { name: N.markReadSelected }).click();
        await expect(lanes.locator('[aria-current="page"]')).toHaveText(N.laneAction);
        await expect(pinned.getByRole("link", { name: "SC-2: se debe rehacer la orden" })).toBeVisible();

        // Hecho clears a row from the inbox.
        await page.getByRole("button", { name: `${N.done}: Informe fallido de prueba` }).click();
        await expect(page.getByText("Informe fallido de prueba", { exact: true })).toHaveCount(0);
        await expect.poll(() => prisma.notification.count({ where: { userId: admin.id, projectId: project.id, doneAt: { not: null } } })).toBe(1);
        await page.reload();
        await expect(page.getByText("Informe fallido de prueba", { exact: true })).toHaveCount(0);

        // Completions: one row per block per day.
        await page.goto("/app/notifications?lane=activity");
        await page.waitForLoadState("networkidle");
        const rollup = N.rollup.replace("{place}", "Oficina de Mantenimiento").replace("{count}", "4");
        await expect(page.getByRole("link", { name: rollup })).toHaveCount(1);
        await expect(page.locator(".notif-row")).toHaveCount(1);
        await assertNoHorizontalOverflow(page, "activity lane");
        await page.screenshot({ animations: "disabled", fullPage: true, path: `e2e/artifacts/r-05/activity-${lang}-${theme}-${width}.png` });
        await page.getByRole("button", { name: `${N.done}: ${rollup}` }).click();
        await expect.poll(() => prisma.notification.count({ where: { userId: admin.id, projectId: project.id, doneAt: { not: null } } })).toBe(5);
      } finally {
        await own.remove();
      }
    });
  }
}
