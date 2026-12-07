import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme } from "./helpers/prefs";
import { OBRA, startsWith } from "./helpers/partida";
import { assertNoHorizontalOverflow } from "./helpers/watch";
import { dictionaries } from "../src/i18n/dictionaries";

// R-08: in a bloque, the cards stop repeating its name and the Cuaderno sits
// beside the grid on a wide screen, or one jump away on a phone.

for (const lang of ["es", "en"] as const) {
  for (const theme of ["dark", "light"] as const) {
    test(`the cuaderno sits beside the grid, or one jump below it (${lang}, ${theme})`, async ({ page }, info) => {
      const t = dictionaries[lang];
      const width = info.project.name === "phone" ? 390 : 1440;
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await setLang(page, lang);
      await setTheme(page, theme);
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
        // Cards keep two columns; a long bloque (rows) is one line per partida.
        const rows = await list.evaluate((el) => el.classList.contains("is-rows"));
        expect(columns, "the list keeps its columns").toBe(rows ? 1 : 2);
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
