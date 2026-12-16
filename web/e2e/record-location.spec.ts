import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { follow, OBRA, openTestPartida, sealedCard, startsWith } from "./helpers/partida";
import { setLang, setTheme } from "./helpers/prefs";
import { dictionaries } from "../src/i18n/dictionaries";

for (const lang of ["es", "en"] as const) {
  for (const theme of ["dark", "light"] as const) {
    test(`location denied requires confirmation and marks the sealed entry (${lang}, ${theme})`, async ({ page }, info) => {
      test.setTimeout(90_000);
      const width = info.project.name === "phone" ? 390 : 1440;
      await page.setViewportSize({ width, height: 900 });
      await setLang(page, lang);
      await setTheme(page, theme);
      await page.addInitScript(() => {
        const browser = window as Window & { gpsCalls?: number };
        browser.gpsCalls = 0;
        navigator.geolocation.getCurrentPosition = (_, fail) => {
          browser.gpsCalls = (browser.gpsCalls ?? 0) + 1;
          queueMicrotask(() => fail?.({ code: 1 } as GeolocationPositionError));
        };
      });

      const t = dictionaries[lang];
      await loginAs(page, "admin");
      await page.goto("/app/obras");
      await follow(page, startsWith(OBRA));
      await page.goto(`${new URL(page.url()).pathname}/solicitudes`);
      await page.getByRole("button", { name: t.changes.new }).click();
      const sheet = page.getByRole("dialog", { name: t.changes.new });
      await expect(sheet.getByRole("radio").first()).toBeFocused();
      expect(await page.evaluate(() => (window as Window & { gpsCalls?: number }).gpsCalls)).toBe(0);
      await expect(sheet.getByRole("alert")).toHaveCount(0);
      await expect(sheet.getByText(t.gps.reasons.denied)).toHaveCount(0);
      await sheet.getByPlaceholder(t.changes.fieldTitle).fill("GPS");
      await expect(sheet.getByText(t.gps.reasons.denied, { exact: false })).toBeVisible();
      await page.screenshot({ animations: "disabled", path: `e2e/artifacts/r-01/request-${lang}-${theme}-${width}.png` });

      await openTestPartida(page, t);
      const text = `GPS denied ${lang} ${theme} ${width} ${Date.now()}`;
      const composer = page.locator("#composer");
      await composer.getByPlaceholder(t.composer.placeholder).fill(text);
      await expect(composer.getByText(t.gps.reasons.denied, { exact: false })).toBeVisible();
      const submit = composer.getByRole("button", { name: startsWith(t.composer.submit) });
      await submit.click();
      await expect(sealedCard(page, text)).toHaveCount(0);
      await composer.getByRole("button", { name: t.gps.cancel, exact: true }).click();
      await expect(sealedCard(page, text)).toHaveCount(0);
      await submit.click();
      await page.screenshot({ animations: "disabled", path: `e2e/artifacts/r-01/confirm-${lang}-${theme}-${width}.png` });
      await composer.getByRole("button", { name: t.gps.saveWithout, exact: true }).click();
      const card = sealedCard(page, text);
      await expect(card.locator(".location-chip.is-missing")).toHaveText(t.record.sealedNoLocation);
      await expect(page.getByText(/GPS sin GPS|GPS no GPS/)).toHaveCount(0);
      await card.scrollIntoViewIfNeeded();
      await page.screenshot({ animations: "disabled", path: `e2e/artifacts/r-01/sealed-${lang}-${theme}-${width}.png` });
    });
  }
}
