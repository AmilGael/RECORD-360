import { test, expect } from "./helpers/guards";
import { setLang, setTheme } from "./helpers/prefs";
import type { Lang } from "../src/i18n/dictionaries";

const langs: Lang[] = ["es", "en"];

for (const lang of langs) {
  for (const theme of ["dark", "light"] as const) {
    test(`R-25 each public page has one main (${lang}, ${theme})`, async ({ page }, info) => {
      const phone = info.project.name === "phone";
      const width = phone ? 390 : 1440;
      await page.setViewportSize({ width, height: phone ? 844 : 900 });
      await setLang(page, lang);
      await setTheme(page, theme);
      await page.goto("/");
      await expect(page.locator("main")).toHaveCount(1);
      await page.screenshot({ animations: "disabled", caret: "initial", path: `e2e/artifacts/r-25/home-${lang}-${theme}-${width}.png` });
      await page.goto("/request-access");
      await expect(page.locator("main")).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.screenshot({ animations: "disabled", caret: "initial", path: `e2e/artifacts/r-25/access-${lang}-${theme}-${width}.png` });
    });
  }
}
