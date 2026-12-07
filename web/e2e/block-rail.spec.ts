import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme } from "./helpers/prefs";
import { PrismaClient } from "@prisma/client";
import { OBRA, startsWith } from "./helpers/partida";
import { assertLocalDatabase } from "./setup/carga-load";
import { assertNoHorizontalOverflow } from "./helpers/watch";
import { dictionaries } from "../src/i18n/dictionaries";

// R-08: in a bloque, the cards stop repeating its name and the Cuaderno sits
// beside the grid on a wide screen, or one jump away on a phone.

const prisma = new PrismaClient();
test.afterAll(() => prisma.$disconnect());

/** Cocina must be a long bloque (rows) whatever the database held before: top it up to 13 partidas. */
async function ensureLongCocina() {
  assertLocalDatabase();
  const segment = await prisma.segment.findFirst({ where: { name: "Cocina", project: { name: OBRA } }, select: { id: true, projectId: true } });
  if (!segment) throw new Error(`Run the @setup fixture first: no Cocina block in ${OBRA}.`);
  const have = await prisma.partida.count({ where: { segmentId: segment.id, deletedAt: null } });
  for (let i = have; i < 13; i++) {
    await prisma.partida.create({ data: { projectId: segment.projectId, segmentId: segment.id, name: `R-08 fila ${i}`, progressPct: 10 } });
  }
}

for (const lang of ["es", "en"] as const) {
  for (const theme of ["dark", "light"] as const) {
    test(`the cuaderno sits beside the grid, or one jump below it (${lang}, ${theme})`, async ({ page }, info) => {
      const t = dictionaries[lang];
      const width = info.project.name === "phone" ? 390 : 1440;
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await setLang(page, lang);
      await setTheme(page, theme);
      await ensureLongCocina();
      await loginAs(page, "admin");
      await page.goto("/app");
      const obra = page.getByRole("link", { name: startsWith(OBRA) }).first();
      await page.goto((await obra.getAttribute("href"))!);
      const bloque = page.getByRole("link", { name: startsWith("Cocina") }).first();
      await page.goto((await bloque.getAttribute("href"))!);
      await page.waitForLoadState("networkidle");

      const cards = page.locator(".partida-card");
      await expect(cards.first()).toBeVisible();
      await expect(cards.locator(".bloque-label")).toHaveCount(0);
      // The bloque is still named once, above the grid.
      await expect(page.locator(".partida-grid-head .bloque-label")).toHaveText("Cocina");

      const grid = (await page.locator(".partida-groups").boundingBox())!;
      const panel = page.locator("#bloque-cuaderno");
      const rail = (await panel.boundingBox())!;
      const jump = page.getByRole("link", { name: t.project.jumpCuaderno });
      await assertNoHorizontalOverflow(page, "bloque view");

      if (width === 1440) {
        expect(rail.x, "cuaderno to the right of the grid").toBeGreaterThanOrEqual(grid.x + grid.width);
        expect(rail.y, "cuaderno visible without scrolling").toBeLessThan(700);
        await expect(jump).toBeHidden();
        const list = page.locator(".partida-grid").first();
        const columns = await list.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
        // A long bloque (Cocina) is one line per partida.
        await expect(list).toHaveClass(/is-rows/);
        expect(columns, "rows are a single column").toBe(1);
      } else {
        expect(rail.y, "cuaderno below the grid").toBeGreaterThanOrEqual(grid.y + grid.height);
        await expect(jump).toBeVisible();
        const entries = await page.evaluate(() => history.length);
        await jump.click();
        await expect(panel).toBeInViewport();
        // No history entry: Volver and the browser's back keep working as before.
        expect(await page.evaluate(() => history.length)).toBe(entries);
        await page.evaluate(() => window.scrollTo(0, 0));
      }
      await page.screenshot({ animations: "disabled", fullPage: true, path: `e2e/artifacts/r-08/bloque-${lang}-${theme}-${width}.png` });
    });
  }
}

test("a short bloque keeps two-column cards", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "two columns need the wide screen");
  await page.setViewportSize({ width: 1440, height: 900 });
  await setLang(page, "es");
  await loginAs(page, "admin");
  await page.goto("/app");
  const obra = page.getByRole("link", { name: startsWith(OBRA) }).first();
  await page.goto((await obra.getAttribute("href"))!);
  const bloque = page.getByRole("link", { name: startsWith("Lavandería") }).first();
  await page.goto((await bloque.getAttribute("href"))!);
  await page.waitForLoadState("networkidle");
  const list = page.locator(".partida-grid").first();
  await expect(list).toBeVisible();
  await expect(list).not.toHaveClass(/is-rows/);
  expect(await list.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length), "cards keep two columns").toBe(2);
});
