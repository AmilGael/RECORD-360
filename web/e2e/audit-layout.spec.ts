import { PrismaClient } from "@prisma/client";
import type { Locator, Page } from "@playwright/test";
import { dictionaries } from "../src/i18n/dictionaries";
import { test, expect } from "./helpers/guards";
import { createOwnCompany } from "./helpers/own-company";
import { setLang, setTheme } from "./helpers/prefs";
import { assertNoHorizontalOverflow } from "./helpers/watch";
import { assertLocalDatabase } from "./setup/carga-load";

// AUDIT layout defects, at the phone and desktop widths.

const prisma = new PrismaClient();
test.afterAll(() => prisma.$disconnect());

const box = async (locator: Locator) => (await locator.boundingBox())!;
const border = (locator: Locator) => locator.evaluate((el) => parseFloat(getComputedStyle(el).borderTopWidth));

/** True when the placeholder is drawn whole inside its input. */
const placeholderFits = (input: Locator) => input.evaluate((el: HTMLInputElement) => {
  const s = getComputedStyle(el);
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
  return ctx.measureText(el.placeholder).width <= el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
});

for (const [lang, theme] of [["es", "light"], ["en", "dark"]] as const) {
  test(`audit layout (${lang}, ${theme})`, async ({ page, baseURL }, info) => {
    expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
    assertLocalDatabase();
    test.setTimeout(120_000);
    const t = dictionaries[lang];
    const phone = info.project.name === "phone";
    const width = phone ? 390 : 1440;
    await page.setViewportSize({ width, height: 900 });
    await setLang(page, lang);
    await setTheme(page, theme);
    const own = await createOwnCompany(prisma, `lay-${lang}-${width}-${Date.now()}`);
    const shot = (target: Page | Locator, name: string) =>
      target.screenshot({ animations: "disabled", path: `e2e/artifacts/audit/layout-${name}-${lang}-${width}.png` });
    const settle = async (url: string) => {
      await page.goto(url);
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => document.fonts.ready);
    };

    try {
      const projectId = own.project.id;
      const segment = await prisma.segment.create({ data: { projectId, name: "Torre" } });
      const partida = await prisma.partida.create({ data: { projectId, segmentId: segment.id, name: "Losa" } });
      const closedSegment = await prisma.segment.create({ data: { projectId, name: "Cerrada", closedAt: new Date() } });
      const fresh = await prisma.partida.create({ data: { projectId, segmentId: segment.id, name: "Muro" } });
      await prisma.registro.create({
        data: { partidaId: partida.id, authorId: own.user.id, text: "Vaciado", prevHash: "0".repeat(64), hash: "f".repeat(64), serverCreatedAt: new Date() },
      });
      await own.login(page, lang);

      // Block cards: opening is the bordered action, the admin actions live in Más acciones.
      await settle(`/app/projects/${projectId}`);
      const card = page.locator(".bloque-card").filter({ hasText: "Torre" });
      const open = card.getByRole("link", { name: t.project.openBloque, exact: true });
      const menu = card.getByRole("button", { name: t.project.moreActions, exact: true });
      expect.soft(await border(open), "open block is a button").toBeGreaterThan(0);
      if (phone) {
        for (const control of [open, menu]) expect.soft((await box(control)).height).toBeGreaterThanOrEqual(43.99);
      }
      const o = await box(open), m = await box(menu);
      expect.soft(Math.abs(o.y + o.height / 2 - (m.y + m.height / 2)), "Ver bloque and menu share a line").toBeLessThanOrEqual(1);
      // Every footer sits inside its card and the first row lines up.
      const cards = page.locator(".bloque-card");
      const firstRow: number[] = [];
      for (let i = 0; i < await cards.count(); i += 1) {
        const c = await box(cards.nth(i)), f = await box(cards.nth(i).locator(".bloque-card-actions"));
        expect.soft(f.y + f.height, "footer inside card").toBeLessThanOrEqual(c.y + c.height + 0.5);
        expect.soft(f.x + f.width, "footer inside card width").toBeLessThanOrEqual(c.x + c.width + 0.5);
        if (Math.abs(c.y - (await box(cards.first())).y) < 1) firstRow.push((await box(cards.nth(i).locator(".bloque-open"))).y);
      }
      expect.soft(Math.max(...firstRow) - Math.min(...firstRow), "Ver bloque y across first row").toBeLessThanOrEqual(1);
      await assertNoHorizontalOverflow(page, "block cards");
      await shot(card, "block-card");

      // The menu holds Cerrar and Borrar and stays inside the screen.
      await menu.click();
      await expect(card.getByRole("button", { name: t.lifecycle.closeBlock, exact: true })).toBeVisible();
      await expect(card.getByRole("button", { name: t.project.deleteBloque })).toHaveCount(0);
      const panel = await box(card.locator(".overflow-panel"));
      expect.soft(panel.x, "panel inside left edge").toBeGreaterThanOrEqual(0);
      expect.soft(panel.x + panel.width, "panel inside right edge").toBeLessThanOrEqual(width);
      await assertNoHorizontalOverflow(page, "block card menu");
      await shot(page, "block-card-menu");

      // A closed bloque: Reabrir and Borrar in the menu, still inside the screen.
      await page.keyboard.press("Escape");
      const closedCard = page.locator(".bloque-card").filter({ hasText: closedSegment.name });
      await closedCard.getByRole("button", { name: t.project.moreActions, exact: true }).click();
      await expect(closedCard.getByRole("button", { name: t.lifecycle.reopenBlock, exact: true })).toBeVisible();
      const closedPanel = await box(closedCard.locator(".overflow-panel"));
      expect.soft(closedPanel.x).toBeGreaterThanOrEqual(0);
      expect.soft(closedPanel.x + closedPanel.width).toBeLessThanOrEqual(width);
      // Borrar asks first, in a modal that also stays inside the screen.
      await closedCard.getByRole("button", { name: t.project.deleteBloque }).click();
      const confirmDelete = page.getByRole("dialog", { name: t.project.deleteBloque });
      await expect(confirmDelete).toBeVisible();
      await expect(confirmDelete.getByRole("button", { name: t.project.deleteBloque, exact: true })).toBeVisible();
      await expect(confirmDelete.getByRole("button", { name: t.project.no, exact: true })).toBeVisible();
      await shot(page, "block-card-confirm");
      const confirmBox = await box(confirmDelete);
      expect.soft(confirmBox.x, "confirm inside left edge").toBeGreaterThanOrEqual(0);
      expect.soft(confirmBox.x + confirmBox.width, "confirm inside right edge").toBeLessThanOrEqual(width);
      await confirmDelete.getByRole("button", { name: t.project.no, exact: true }).click();
      await expect(confirmDelete).toBeHidden();
      expect(await prisma.segment.count({ where: { id: closedSegment.id } }), "cancel keeps the bloque").toBe(1);

      // Cuaderno header: meter and menu are centred on one line.
      await settle(`/app/projects/${projectId}?block=${segment.id}`);
      const meter = await box(page.locator(".space-meter"));
      const trigger = await box(page.locator(".space-head-side").getByRole("button", { name: t.project.moreActions, exact: true }));
      expect.soft(Math.abs(meter.y + meter.height / 2 - (trigger.y + trigger.height / 2)), "meter and menu centred").toBeLessThanOrEqual(1);
      await shot(page.locator(".space-head"), "cuaderno-head");

      // Bloque title row: Renombrar is a button as tall as Nueva partida, on the same line.
      const rename = await box(page.locator(".partida-grid-actions summary"));
      const create = await box(page.getByRole("button", { name: t.project.newPartidaButton, exact: true }));
      expect.soft(Math.abs(rename.height - create.height), "Renombrar and Nueva partida heights").toBeLessThanOrEqual(1);
      expect.soft(Math.abs(rename.y - create.y), "Renombrar and Nueva partida line").toBeLessThanOrEqual(1);
      await page.locator(".partida-grid-actions summary").click();
      await expect(page.locator(".partida-grid-actions form input[name=name]")).toBeVisible();
      await assertNoHorizontalOverflow(page, "rename open");
      await shot(page, "rename-open");

      // A partida nobody started still shows its state as a badge.
      await settle(`/app/projects/${projectId}?block=${segment.id}`);
      const badge = page.locator(".partida-card").filter({ hasText: fresh.name }).locator(".state-badge");
      await expect.soft(badge).toBeVisible();
      expect.soft(await border(badge), "not started badge border").toBeGreaterThan(0);
      expect.soft(await badge.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
      await shot(page.locator(".partida-card").filter({ hasText: fresh.name }), "badge");

      await settle(`/app/partidas/${partida.id}`);
      // The three header actions are one height.
      const actions = [
        page.getByRole("button", { name: t.partida.verify, exact: true }),
        page.getByRole("link", { name: t.exports.partidaPdf, exact: true }),
        page.getByRole("button", { name: t.project.moreActions, exact: true }),
      ];
      const heights = [];
      for (const action of actions) heights.push((await box(action)).height);
      expect.soft(Math.max(...heights) - Math.min(...heights), `header action heights ${heights.join(" ")}`).toBeLessThanOrEqual(1);
      expect.soft(Math.min(...heights)).toBeGreaterThanOrEqual(43.99);

      // The location example is readable, not cut mid-word.
      const location = page.locator('#composer input[name="location"]');
      expect.soft(await placeholderFits(location), "location placeholder is cut").toBe(true);
      await shot(page.locator("#composer"), "composer");

      // The record card's header follows the card's rounded corners.
      const record = page.locator(".record-card").filter({ has: page.locator(".record-seal") });
      await record.scrollIntoViewIfNeeded();
      const head = record.locator(".record-head");
      expect.soft(await head.evaluate((el) => parseFloat(getComputedStyle(el).borderTopLeftRadius))).toBeGreaterThan(0);
      expect.soft(await head.evaluate((el) => parseFloat(getComputedStyle(el).borderTopRightRadius))).toBeGreaterThan(0);
      await shot(record, "record-card");
      await assertNoHorizontalOverflow(page, "partida");
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot(page, "partida-header");

      // Three audiences: one row on a wide screen, one column on a phone.
      await settle(`/app/projects/${projectId}/informes`);
      const options = page.locator("form.informes-card .ui-radio-card");
      await expect.soft(options).toHaveCount(3);
      const places = [await box(options.nth(0)), await box(options.nth(1)), await box(options.nth(2))];
      const rows = new Set(places.map((p) => Math.round(p.y))).size;
      expect.soft(rows, "audience rows").toBe(phone ? 3 : 1);
      await assertNoHorizontalOverflow(page, "informes");
      await shot(page.locator("form.informes-card"), "audiences");
    } finally {
      await own.remove();
    }
  });
}
