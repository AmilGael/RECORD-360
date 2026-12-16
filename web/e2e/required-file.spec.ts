import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme } from "./helpers/prefs";
import { OBRA, follow, startsWith } from "./helpers/partida";
import { dictionaries } from "../src/i18n/dictionaries";

for (const lang of ["es", "en"] as const) {
  for (const theme of ["dark", "light"] as const) {
    test(`empty file uploads explain what is required (${lang}, ${theme})`, async ({ page }, info) => {
      const t = dictionaries[lang];
      const message = t.serverErrors.fileRequired;
      if (info.project.name === "desktop") await page.setViewportSize({ width: 1440, height: 900 });
      await setLang(page, lang);
      await setTheme(page, theme);
      await loginAs(page, "admin");
      // The company seal lives in Settings -> Empresa (ADMIN only).
      await page.goto("/app/settings#empresa");
      await page.waitForLoadState("networkidle");
      const seal = page.locator("form").filter({ has: page.locator('input[name="seal"]') });
      await seal.getByRole("button", { name: t.admin.sealUpload }).click();
      await expect(seal.getByRole("alert")).toHaveText(message, { timeout: 3000 });
      await expect(seal.getByRole("button", { name: t.admin.chooseFile })).toBeFocused();
      await page.screenshot({ path: `e2e/artifacts/required-file/seal-${lang}-${theme}-${info.project.name}.png` });

      await page.goto("/app/obras");
      await follow(page, startsWith(OBRA));
      await page.goto(`${new URL(page.url()).pathname}/planos`);
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: t.planos.upload }).click();
      const planosSheet = page.getByRole("dialog", { name: t.planos.upload });
      // `has` resolves inside each form, so it takes a form-relative locator.
      const planos = planosSheet.locator("form").filter({ has: page.locator('input[type="file"][name="file"]') });
      await planos.getByRole("button", { name: t.planos.upload }).click();
      await expect(planos.getByRole("alert")).toHaveText(message, { timeout: 3000 });
      await expect(planos.getByRole("button", { name: t.planos.choose })).toBeFocused();
      await page.screenshot({ path: `e2e/artifacts/required-file/planos-${lang}-${theme}-${info.project.name}.png` });
    });
  }
}
