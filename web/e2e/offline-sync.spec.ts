import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme } from "./helpers/prefs";
import { fillAndSubmit, openTestPartida, sealedCard } from "./helpers/partida";
import { dictionaries } from "../src/i18n/dictionaries";

for (const lang of ["es", "en"] as const) {
  const t = dictionaries[lang];
  for (const theme of ["dark", "light"] as const) {
    test(`queued entry survives failures and can sync now (${lang}, ${theme})`, async ({ page, consoleGuard }, info) => {
      consoleGuard.allow(/^console\.error: Failed to load resource: the server responded with a status of 503/);
      if (info.project.name === "desktop") await page.setViewportSize({ width: 1440, height: 900 });
      await setLang(page, lang);
      await setTheme(page, theme);
      await loginAs(page, "resident");
      await openTestPartida(page, t);
      const partidaUrl = page.url();
      const requestStarts: number[] = [];
      let accept = false;
      await page.route("**/api/offline/registros", (route) => {
        requestStarts.push(Date.now());
        return accept ? route.continue() : route.fulfill({ status: 503, json: { errorCode: "generic" } });
      });

      const text = `Reintento ${lang} ${theme} ${info.project.name} ${Date.now()}`;
      await fillAndSubmit(page, t, text);
      const bar = page.locator(".offline-sync-bar");
      const count = lang === "es" ? "1 registro sin sincronizar" : "1 unsynced entry";
      await expect(bar).toContainText(count);
      const entry = page.locator(".queued-entry").filter({ hasText: text });
      await expect(entry).toContainText(t.offlineCapture.pendingOne);
      await expect(entry).toContainText(t.offlineCapture.errorTitle);
      expect(requestStarts.length).toBeGreaterThanOrEqual(3);
      expect(requestStarts[1] - requestStarts[0]).toBeGreaterThanOrEqual(1_500);
      expect(requestStarts[2] - requestStarts[1]).toBeGreaterThanOrEqual(3_500);
      await entry.scrollIntoViewIfNeeded();
      await expect(bar).toBeInViewport();
      await page.screenshot({ path: `e2e/artifacts/offline-sync/stuck-${lang}-${theme}-${info.project.name}.png` });

      await page.goto("/app");
      await expect(bar).toContainText(count);
      await page.goto(partidaUrl);
      await expect(entry).toContainText(text);

      accept = true;
      await bar.getByRole("button", { name: lang === "es" ? "Sincronizar ahora" : "Sync now", exact: true }).click();
      await expect(bar).toHaveCount(0);
      await expect(entry).toHaveCount(0);
      await expect(sealedCard(page, text)).toContainText(lang === "es" ? "Sincronizado" : "Synced");
      await expect(sealedCard(page, text)).toContainText(t.record.sealedNoLocation);
      await sealedCard(page, text).scrollIntoViewIfNeeded();
      await page.screenshot({ path: `e2e/artifacts/offline-sync/sealed-${lang}-${theme}-${info.project.name}.png` });
    });
  }
}
