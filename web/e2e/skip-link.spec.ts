import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";

const langs: Lang[] = ["es", "en"];

for (const lang of langs) {
  const t = dictionaries[lang];
  for (const theme of ["dark", "light"] as const) {
    test(`R-23 the skip link is the first tab stop (${lang}, ${theme})`, async ({ page }, info) => {
      const phone = info.project.name === "phone";
      const width = phone ? 390 : 1440;
      await page.setViewportSize({ width, height: phone ? 844 : 900 });
      await setLang(page, lang);
      await setTheme(page, theme);
      await loginAs(page, "admin");
      await page.goto("/app");
      await page.waitForLoadState("networkidle");
      await page.locator("main.app-shell-main").waitFor();

      await page.keyboard.press("Tab");
      const skip = page.getByRole("link", { name: t.sidebar.skipToContent, exact: true });
      await expect(skip).toBeFocused();
      await page.screenshot({ animations: "disabled", caret: "initial", path: `e2e/artifacts/r-23/focused-${lang}-${theme}-${width}.png` });

      await page.keyboard.press("Enter");
      await expect(page.locator("main.app-shell-main")).toBeFocused();

      await page.keyboard.press("Tab");
      // Positive check: focus dropping to <body> or staying on <main> both fail.
      const where = await page.evaluate(() => {
        const el = document.activeElement;
        const main = document.querySelector("main.app-shell-main");
        return { tag: el?.tagName ?? "none", insideMain: !!el && el !== main && !!main?.contains(el) };
      });
      expect(where.insideMain, `the stop after the skip is a control in the content, got <${where.tag}>`).toBe(true);
    });
  }
}
