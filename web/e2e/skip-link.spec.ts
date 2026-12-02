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
      const main = page.locator("main.app-shell-main");
      await expect(main).toBeFocused();
      const next = await page.evaluate(() => document.activeElement?.closest("main.app-shell-main, .app-sidebar, .appbar")?.className ?? "");
      expect(next, "the next stop stays in the content").toContain("app-shell-main");
      await page.keyboard.press("Tab");
      const after = await page.evaluate(() => document.activeElement?.closest(".app-sidebar, .appbar, main.app-shell-main")?.className ?? "");
      expect(after, "tab after the skip does not return to the sidebar").not.toContain("app-sidebar");
      expect(after, "tab after the skip does not return to the app bar").not.toContain("appbar");
    });
  }
}
