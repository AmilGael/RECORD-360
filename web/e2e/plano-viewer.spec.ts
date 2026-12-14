import { mkdir } from "node:fs/promises";
import path from "node:path";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme, type Theme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";
import { OBRA, startsWith } from "./helpers/partida";

const langs: Lang[] = ["es", "en"];
const themes: Theme[] = ["dark", "light"];

for (const lang of langs) {
  const t = dictionaries[lang];

  for (const theme of themes) {
    test(`R-14 a plan opens in the page (${lang}, ${theme})`, async ({ page }, info) => {
      test.setTimeout(120_000);
      const phone = info.project.name === "phone";
      await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1440, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await setLang(page, lang);
      await setTheme(page, theme);
      await loginAs(page, "admin");

      await page.goto("/app/obras");
      await page.waitForLoadState("networkidle");
      const obra = page.getByRole("link", { name: startsWith(OBRA) }).first();
      await expect(obra).toBeVisible();
      const href = await obra.getAttribute("href");
      if (!href) throw new Error("obra has no href");
      await page.goto(`${href}/planos`);
      await page.waitForLoadState("networkidle");

      const card = page.getByRole("button", { name: /Planta Eléctrica/ }).first();
      await expect(card).toBeVisible();

      let popped = false;
      page.on("popup", () => {
        popped = true;
      });
      await card.click();

      const viewer = page.locator(".plano-viewer");
      const back = viewer.getByRole("button", { name: t.planos.back, exact: true });
      await expect(back).toBeVisible();
      await expect(viewer.getByRole("button", { name: t.planos.zoomIn })).toBeVisible();
      await expect(viewer.getByRole("button", { name: t.planos.zoomOut })).toBeEnabled();
      const canvas = viewer.locator("canvas");
      await expect(canvas.first()).toBeVisible({ timeout: 25_000 });
      await expect.poll(async () => canvas.first().evaluate((el) => (el as HTMLCanvasElement).width)).toBeGreaterThan(10);
      expect(popped).toBe(false);

      await viewer.getByRole("button", { name: t.planos.zoomIn }).click();
      await expect(viewer.getByText("125%")).toBeVisible();
      // The zoomed sheet is drawn, not just sized: the middle pixel has ink.
      await expect.poll(async () => canvas.first().evaluate((el) => {
        const sheet = el as HTMLCanvasElement;
        const pixel = sheet.getContext("2d")!.getImageData(sheet.width / 2, sheet.height / 2, 1, 1).data;
        return pixel[3] === 255 && pixel[0] + pixel[1] + pixel[2] < 700;
      })).toBe(true);

      const dir = path.join("e2e", "artifacts", "r-14");
      await mkdir(dir, { recursive: true });
      await page.screenshot({
        path: path.join(dir, `${info.project.name}-${lang}-${theme}.png`),
        fullPage: true,
      });

      await back.click();
      await expect(page.getByRole("searchbox", { name: t.planos.search })).toBeVisible();
    });
  }
}
