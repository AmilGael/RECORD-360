import { test, expect } from "./helpers/guards";
import { setLang, setTheme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";

const langs: Lang[] = ["es", "en"];

/** Computed color with its alpha; `rgb()` without one is opaque. */
function rgba(color: string): [number, number, number, number] {
  const match = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (!match) throw new Error(`unparsed color ${color}`);
  return [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4] ?? 1)];
}

for (const lang of langs) {
  const label = dictionaries[lang].landing.ctaAccess;
  for (const theme of ["dark", "light"] as const) {
    test(`R-28 Solicitar acceso is orange in the page and outline in the header (${lang}, ${theme})`, async ({ page }, info) => {
      const phone = info.project.name === "phone";
      const width = phone ? 390 : 1440;
      await page.setViewportSize({ width, height: phone ? 844 : 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await setLang(page, lang);
      await setTheme(page, theme);
      await page.goto("/");

      const header = page.locator(".appbar").getByRole("link", { name: label });
      const primaries = page.locator("main").getByRole("link", { name: label });
      await expect(header).toHaveCount(1);
      await expect(primaries).toHaveCount(2);
      await expect(header).toHaveClass(/btn-outline/);
      await expect(primaries.first()).toHaveClass(/btn-accent/);
      await expect(primaries.nth(1)).toHaveClass(/btn-accent/);

      const headerBg = rgba(await header.evaluate((el) => getComputedStyle(el).backgroundColor));
      const primaryBg = rgba(await primaries.first().evaluate((el) => getComputedStyle(el).backgroundColor));
      expect(headerBg[3], "the header button has no fill").toBe(0);
      // Rust fill, not the light ink fill the header used to wear.
      expect(primaryBg[0]).toBeGreaterThan(160);
      expect(primaryBg[1]).toBeLessThan(120);
      expect(primaryBg[2]).toBeLessThan(80);

      await page.screenshot({
        animations: "disabled",
        caret: "initial",
        path: `e2e/artifacts/r-28/landing-${lang}-${theme}-${width}.png`,
      });

      await page.goto("/request-access");
      const submit = page.locator("form button[type='submit']");
      await expect(submit).toHaveClass(/btn-accent/);
      const submitBg = rgba(await submit.evaluate((el) => getComputedStyle(el).backgroundColor));
      expect(submitBg[0]).toBeGreaterThan(160);
      expect(submitBg[1]).toBeLessThan(120);
      await page.screenshot({
        animations: "disabled",
        caret: "initial",
        path: `e2e/artifacts/r-28/access-${lang}-${theme}-${width}.png`,
      });
    });
  }
}
