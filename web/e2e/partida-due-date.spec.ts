import { PrismaClient } from "@prisma/client";
import { dictionaries } from "../src/i18n/dictionaries";
import { formatDueDate } from "../src/lib/partida/due-date";
import { zonedDate } from "../src/lib/time/zone";
import { test, expect } from "./helpers/guards";
import { createOwnCompany } from "./helpers/own-company";
import { openPanelMenu } from "./helpers/partida";
import { setLang, setTheme } from "./helpers/prefs";
import { assertNoHorizontalOverflow } from "./helpers/watch";
import { assertLocalDatabase } from "./setup/carga-load";

// R-06 (owner decision 1A): an optional due date on a partida, set on create
// and edit, shown on the card, panel and page, and listed in Pendientes once past.

const prisma = new PrismaClient();
test.afterAll(() => prisma.$disconnect());

/** What a person types: day first in Spanish; the English native control takes the ISO value. */
const typed = (iso: string, lang: "es" | "en") => (lang === "es" ? iso.split("-").reverse().join("/") : iso);
const daysFromToday = (days: number) =>
  new Date(new Date(`${zonedDate(new Date())}T00:00:00Z`).getTime() + days * 86_400_000).toISOString().slice(0, 10);

for (const lang of ["es", "en"] as const) {
  for (const theme of ["dark", "light"] as const) {
    test(`partida due date, from create to Pendientes (${lang}, ${theme})`, async ({ page, baseURL }, info) => {
      expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
      assertLocalDatabase();
      const t = dictionaries[lang];
      const P = t.pendingWork;
      const width = info.project.name === "phone" ? 390 : 1440;
      await page.setViewportSize({ width, height: 900 });
      await setLang(page, lang);
      await setTheme(page, theme);

      const own = await createOwnCompany(prisma, `due-${lang}-${theme}-${width}-${Date.now()}`);
      const shot = (name: string) =>
        page.screenshot({ animations: "disabled", fullPage: true, path: `e2e/artifacts/r-06/due-${name}-${lang}-${theme}-${width}.png` });
      const posted = () => page.waitForResponse((r) => r.request().method() === "POST" && Boolean(r.request().headers()["next-action"]));
      try {
        await own.login(page, lang);
        await page.goto(`/app/projects/${own.project.id}?block=__ungrouped`);
        await page.waitForLoadState("networkidle");

        // Create with a date that has passed.
        const past = daysFromToday(-3);
        await page.getByRole("button", { name: t.project.newPartidaButton, exact: true }).first().click();
        const create = page.getByRole("dialog", { name: t.project.newPartidaButton });
        await create.getByPlaceholder(t.project.newPartida).fill("Zapata vencida");
        await create.getByLabel(t.project.dueDateLabel).fill(typed(past, lang));
        await assertNoHorizontalOverflow(page, "new partida sheet");
        await shot("create");
        let answered = posted();
        await create.getByRole("button", { name: t.project.add, exact: true }).click();
        expect((await answered).status()).toBe(200);
        await expect(create).toHaveCount(0);

        const card = page.locator(".partida-card").filter({ hasText: "Zapata vencida" });
        await expect(card).toContainText(`${P.dueLabel}: ${formatDueDate(past, lang)}`);
        await expect(card.locator(".pending-status.is-overdue")).toHaveText(P.overdue);
        await shot("card");
        const stored = await prisma.partida.findFirstOrThrow({ where: { projectId: own.project.id } });
        expect(stored.dueDate!.toISOString().slice(0, 10)).toBe(past);

        // Pendientes and the sidebar count it.
        await page.goto("/app/pending");
        await page.waitForLoadState("networkidle");
        const row = page.locator(".inbox-row").filter({ hasText: "Zapata vencida" });
        await expect(row.locator(".pending-status")).toHaveText(P.overdue);
        await expect(row).toContainText(`${P.typePartida} ·`);
        await expect(row).toContainText(`${P.dueLabel}: ${formatDueDate(past, lang)}`);
        await expect(page.locator('a.sidebar-link[href="/app/pending"] .sidebar-pill')).toHaveText("1");
        await assertNoHorizontalOverflow(page, "pending with a partida");
        await shot("pending");

        await row.getByRole("link", { name: P.viewPartida }).click();
        await page.waitForURL(`**/app/partidas/${stored.id}`);
        await expect(page.locator(".partida-details dd.partida-due")).toContainText(formatDueDate(past, lang));
        await expect(page.locator(".partida-details dd.partida-due")).toContainText(P.overdue);
        await assertNoHorizontalOverflow(page, "partida page with due date");
        await shot("page");

        // Move it into the future from the panel, then clear it.
        const future = daysFromToday(30);
        await page.goto(`/app/projects/${own.project.id}?block=__ungrouped&p=${stored.id}`);
        await page.waitForLoadState("networkidle");
        const panel = page.getByRole("dialog", { name: "Zapata vencida" });
        await openPanelMenu(panel, t);
        await panel.locator("summary").filter({ hasText: t.project.editPartida }).click();
        const form = panel.locator("form").filter({ has: page.locator('[name="dueDate"]') });
        const field = form.getByLabel(t.project.dueDateLabel);
        await field.fill(typed(future, lang));
        answered = posted();
        await form.getByRole("button", { name: t.project.save, exact: true }).click();
        expect((await answered).status()).toBe(200);
        await expect(panel.locator(".partida-due")).toHaveText(`${P.dueLabel}: ${formatDueDate(future, lang)}`);
        await shot("panel");

        await field.fill("");
        answered = posted();
        await form.getByRole("button", { name: t.project.save, exact: true }).click();
        expect((await answered).status()).toBe(200);
        await expect(panel.locator(".partida-due")).toHaveCount(0);
        await expect.poll(async () => (await prisma.partida.findUniqueOrThrow({ where: { id: stored.id } })).dueDate).toBeNull();
        expect(await prisma.auditLog.count({ where: { targetId: stored.id, action: "partida.due_date" } })).toBe(3);

        await page.goto("/app/pending");
        await page.waitForLoadState("networkidle");
        await expect(page.locator(".empty-state")).toContainText(P.empty);
      } finally {
        await own.remove();
      }
    });
  }
}
