import { test, expect } from "./helpers/guards";
import { textContrast } from "./helpers/contrast";
import { setTheme } from "./helpers/prefs";

// AUDIT: the dark-ink button on the signed-out screens stays readable under the
// pointer, by day and at night.

for (const theme of ["dark", "light"] as const) {
  for (const path of ["/login", "/forgot-password"]) {
    test(`hovered ink button passes 4.5:1 on ${path} (${theme})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await setTheme(page, theme);
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const button = page.locator("button.btn-ink");
      const resting = await button.evaluate((el) => getComputedStyle(el).backgroundColor);
      await button.hover();
      await expect.poll(() => button.evaluate((el) => el.matches(":hover"))).toBe(true);
      await expect.poll(() => button.evaluate((el) => el.getAnimations().length)).toBe(0);
      expect(await button.evaluate((el) => getComputedStyle(el).backgroundColor), "hover changes the fill").not.toBe(resting);
      const { ratio, detail } = await textContrast(button);
      expect(ratio, `${path} ${theme}: ${detail}`).toBeGreaterThanOrEqual(4.5);
    });
  }
}
