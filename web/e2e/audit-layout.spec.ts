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
      const fresh = await prisma.partida.create({ data: { projectId, segmentId: segment.id, name: "Muro" } });
      await prisma.registro.create({
        data: { partidaId: partida.id, authorId: own.user.id, text: "Vaciado", prevHash: "0".repeat(64), hash: "f".repeat(64), serverCreatedAt: new Date() },
      });
      await own.login(page, lang);

      // Block cards: opening is the bordered action, closing is the quiet one.
      await settle(`/app/projects/${projectId}`);
      const card = page.locator(".card").filter({ hasText: "Torre" });
      const open = card.getByRole("link", { name: t.project.openBloque, exact: true });
      const close = card.getByRole("button", { name: t.lifecycle.closeBlock, exact: true });
      expect.soft(await border(open), "open block is a button").toBeGreaterThan(0);
      expect.soft(await border(close), "close block is quiet").toBe(0);
      if (phone) {
        for (const control of [open, close]) expect.soft((await box(control)).height).toBeGreaterThanOrEqual(43.99);
      }
      await assertNoHorizontalOverflow(page, "block cards");
      await shot(card, "block-card");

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
      const record = page.locator(".card").filter({ has: page.locator(".record-seal") });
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
      const options = page.locator(".role-option");
      await expect.soft(options).toHaveCount(3);
      const places = [await box(options.nth(0)), await box(options.nth(1)), await box(options.nth(2))];
      const rows = new Set(places.map((p) => Math.round(p.y))).size;
      expect.soft(rows, "audience rows").toBe(phone ? 3 : 1);
      await assertNoHorizontalOverflow(page, "informes");
      await shot(page.locator("form.card"), "audiences");
    } finally {
      await own.remove();
    }
  });
}
