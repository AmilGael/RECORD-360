import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";
import { openTestPartida } from "./helpers/partida";

// R-18: the Recordatorio field had a fixed 260px and ran out of the composer.
const langs: Lang[] = ["es", "en"];

for (const lang of langs) {
  test(`R-18 the reminder field stays inside the composer at 390px (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setLang(page, lang);
    await loginAs(page, "admin");
    await openTestPartida(page, dictionaries[lang]);

    const composer = page.locator("#composer");
    await expect(composer).toBeVisible();
    const outside = await composer.evaluate((form) => {
      const box = form.getBoundingClientRect();
      const style = getComputedStyle(form);
      const right = box.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth);
      const label = [...form.querySelectorAll("label")].find((el) => el.querySelector('[name="reminderDueAt"]'));
      if (!label) throw new Error("no reminder label");
      return [label, ...label.querySelectorAll("input:not([type=hidden]), button")]
        .filter((el) => el.getBoundingClientRect().right > right + 0.5)
        .map((el) => `${el.tagName} ${Math.round(el.getBoundingClientRect().right)} > ${Math.round(right)}`);
    });
    expect(outside).toEqual([]);

    const when = composer.locator('[name="reminderDueAt"]:not([type=hidden]), [data-local-datetime]').first();
    await when.fill("2026-12-30T16:42");
    await when.blur();
    // The longest value must be readable, not clipped.
    if (lang === "es") {
      await when.fill("2026-12-30T12:48");
      await when.blur();
      await expect(when).toHaveValue("30/12/2026, 12:48 p. m.");
      expect(await when.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    }
    await composer.screenshot({ path: `e2e/artifacts/r-18/composer-390-${lang}.png` });
  });
}
