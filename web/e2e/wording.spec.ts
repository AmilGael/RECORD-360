import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";
import { BLOQUE, OBRA, PARTIDA, follow, openPanelMenu, selectPartida, startsWith } from "./helpers/partida";

const langs: Lang[] = ["es", "en"];

/** A screenshot before hydration rewrites input styles and React reports a mismatch. */
async function hydrated(page: Page) {
  await page.waitForFunction(() => {
    const el = document.querySelector("button, a");
    return !!el && Object.keys(el).some((key) => key.startsWith("__react"));
  });
}

for (const lang of langs) {
  const t = dictionaries[lang];
  const other = dictionaries[lang === "es" ? "en" : "es"];
  for (const theme of ["dark", "light"] as const) {
    test(`R-22 app copy uses one term per concept (${lang}, ${theme})`, async ({ page }, info) => {
      const phone = info.project.name === "phone";
      const width = phone ? 390 : 1440;
      await page.setViewportSize({ width, height: phone ? 844 : 900 });
      await setLang(page, lang);
      await setTheme(page, theme);
      await loginAs(page, "admin");
      await page.goto("/app/obras");
      await follow(page, startsWith(OBRA));
      await expect(page.getByRole("button", { name: t.project.newRegistro, exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: other.project.newRegistro, exact: true })).toHaveCount(0);
      await hydrated(page);
      await page.screenshot({ animations: "disabled", caret: "initial", path: `e2e/artifacts/r-22/header-${lang}-${theme}-${width}.png` });

      await follow(page, startsWith(BLOQUE));
      const log = page.getByRole("link", { name: t.project.spaceLog, exact: true });
      await expect(log).toBeVisible();
      await expect(page.getByRole("link", { name: other.project.spaceLog, exact: true })).toHaveCount(0);
      await log.scrollIntoViewIfNeeded();
      await hydrated(page);
      await page.screenshot({ animations: "disabled", caret: "initial", path: `e2e/artifacts/r-22/spaces-${lang}-${theme}-${width}.png` });

      await selectPartida(page, PARTIDA);
      const sheet = page.getByRole("dialog", { name: PARTIDA });
      await expect(sheet.getByRole("link", { name: t.project.openCuaderno, exact: true })).toBeVisible();
      await openPanelMenu(sheet, t);
      await expect(sheet.locator("details.inline-edit > summary", { hasText: t.project.editPartida })).toBeVisible();
      await expect(sheet.getByText(other.project.openCuaderno, { exact: true })).toHaveCount(0);
      await hydrated(page);
      await page.screenshot({ animations: "disabled", caret: "initial", path: `e2e/artifacts/r-22/panel-${lang}-${theme}-${width}.png` });
    });
  }
}
