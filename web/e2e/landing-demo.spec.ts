import { test, expect } from "./helpers/guards";
import { setLang, setTheme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";

const langs: Lang[] = ["es", "en"];

for (const lang of langs) {
  const rec = dictionaries[lang].landing.rec;
  for (const theme of ["dark", "light"] as const) {
    test(`R-26 hero demo is localized and the hash opens without hover (${lang}, ${theme})`, async ({ page }, info) => {
      const phone = info.project.name === "phone";
      const width = phone ? 390 : 1440;
      await page.setViewportSize({ width, height: phone ? 844 : 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await setLang(page, lang);
      await setTheme(page, theme);
      await page.goto("/");

      await expect(page.getByText(rec.whenVal)).toBeVisible();
      await expect(page.getByText(rec.gpsVal).first()).toBeVisible();
      await expect(page.getByText("2026-05-31T08:42:17Z")).toHaveCount(0);

      // The sample tag sits above the strip and never covers the first plate.
      const tag = (await page.locator(".lp-sample").boundingBox())!;
      const plate = (await page.locator(".lp-strip .lp-plate").first().boundingBox())!;
      expect(tag.y + tag.height, "sample tag overlaps the first plate").toBeLessThanOrEqual(plate.y);

      const chips = page.getByRole("button", { name: rec.sealVerified });
      await expect(chips).toHaveCount(2);
      // The phone project reports a coarse pointer: each seal is a 44px target.
      if (phone) {
        for (const chip of await chips.all()) {
          await chip.scrollIntoViewIfNeeded();
          const box = (await chip.boundingBox())!;
          expect(Math.round(box.height * 100) / 100, "seal chip height").toBeGreaterThanOrEqual(44);
          expect(Math.round(box.width * 100) / 100, "seal chip width").toBeGreaterThanOrEqual(44);
        }
      }
      const hashes = page.locator(".lp-seal .lp-hash");
      await expect(hashes).toHaveCount(2);
      await expect(hashes.first()).not.toBeVisible();
      await expect(hashes.nth(1)).not.toBeVisible();

      // Keyboard opens the hash and leaves it open after focus moves on.
      await chips.first().focus();
      await page.keyboard.press("Enter");
      await expect(hashes.first()).toBeVisible();
      await expect(hashes.first()).toHaveText(rec.hash);
      await page.getByRole("link", { name: /Raphel/ }).first().focus();
      await expect(hashes.first()).toBeVisible();

      // A tap opens the second hash with no pointer hover.
      await chips.nth(1).click();
      await page.mouse.move(0, 0);
      await expect(hashes.nth(1)).toBeVisible();
      await expect(hashes.nth(1)).toHaveText(rec.hash);

      await page.screenshot({
        animations: "disabled",
        caret: "initial",
        path: `e2e/artifacts/r-26/hero-${lang}-${theme}-${width}.png`,
      });
    });
  }
}
