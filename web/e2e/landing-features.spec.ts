import { test, expect } from "./helpers/guards";
import { setLang, setTheme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";

const langs: Lang[] = ["es", "en"];

for (const lang of langs) {
  const L = dictionaries[lang].landing;
  for (const theme of ["dark", "light"] as const) {
    test(`R-27 the features block is gone and the steps and stats stay (${lang}, ${theme})`, async ({ page }, info) => {
      const phone = info.project.name === "phone";
      const width = phone ? 390 : 1440;
      await page.setViewportSize({ width, height: phone ? 844 : 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await setLang(page, lang);
      await setTheme(page, theme);
      await page.goto("/");

      await expect(page.getByRole("heading", { name: L.flowSecTitle })).toBeVisible();
      await expect(page.locator(".lp-flow .lp-node")).toHaveCount(4);
      await expect(page.locator(".lp-stat")).toHaveCount(3);
      await expect(page.locator(".lp-cap")).toHaveCount(0);
      await expect(page.locator("#caps")).toHaveCount(0);
      await expect(page.getByRole("link", { name: lang === "es" ? "Capacidades" : "Capabilities" })).toHaveCount(0);
      await expect(page.getByText(lang === "es" ? "Hecho para el campo" : "Built for the field")).toHaveCount(0);

      await page.screenshot({
        animations: "disabled",
        caret: "initial",
        path: `e2e/artifacts/r-27/sections-${lang}-${theme}-${width}.png`,
      });
    });
  }
}
