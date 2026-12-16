import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme } from "./helpers/prefs";
import { BLOQUE, EQUIPO_OBRA, OBRA, startsWith } from "./helpers/partida";
import { assertNoHorizontalOverflow } from "./helpers/watch";
import { assertNoNativeFileInput } from "./helpers/files";
import { dictionaries } from "../src/i18n/dictionaries";

// R-03: one compact strip above the tabs; team, cover and code live in the
// Equipo tab.

async function obraPath(page: Page): Promise<string> {
  await page.goto("/app/obras");
  const link = page.getByRole("main").getByRole("link", { name: startsWith(OBRA) }).first();
  await expect(link).toBeVisible();
  return new URL((await link.getAttribute("href"))!, "http://localhost").pathname;
}

for (const lang of ["es", "en"] as const) {
  for (const theme of ["dark", "light"] as const) {
    test(`project header is one strip and the team lives in its tab (${lang}, ${theme})`, async ({ page }, info) => {
      const width = info.project.name === "phone" ? 390 : 1440;
      await page.setViewportSize({ width, height: 900 });
      await setLang(page, lang);
      await setTheme(page, theme);
      const t = dictionaries[lang];
      await loginAs(page, "admin");
      const base = await obraPath(page);
      await page.goto(base);
      await page.waitForLoadState("networkidle");

      // The first bloque is on screen without scrolling.
      if (width === 1440) {
        await expect(page.getByRole("link", { name: startsWith("Cocina") }).first()).toBeInViewport({ ratio: 1 });
      }
      // Nothing of the old header is left above the tabs.
      await expect(page.getByRole("button", { name: t.project.remove, exact: true })).toHaveCount(0);
      await expect(page.getByRole("button", { name: t.project.assign, exact: true })).toHaveCount(0);
      await expect(page.locator('input[type="file"][name="cover"]')).toHaveCount(0);
      await expect(page.getByRole("heading", { level: 1, name: OBRA })).toBeVisible();
      await assertNoNativeFileInput(page, "partidas tab");
      await assertNoHorizontalOverflow(page, "partidas tab");
      await page.screenshot({ animations: "disabled", path: `e2e/artifacts/r-03/header-${lang}-${theme}-${width}.png` });

      // At most two actions; the rest sits in the overflow menu.
      const actions = page.locator(".project-strip-actions");
      await expect(actions.locator(":scope > *")).toHaveCount(2);
      const more = actions.getByRole("button", { name: t.project.moreActions });
      await more.click();
      await expect(actions.locator("summary", { hasText: t.project.rename })).toBeVisible();
      await expect(actions.getByRole("link", { name: t.project.changeCover })).toBeVisible();
      await expect(actions.getByRole("link", { name: t.project.qrMenu })).toBeVisible();
      await expect(actions.getByRole("button", { name: t.dash.archive })).toBeVisible();
      await page.screenshot({ animations: "disabled", path: `e2e/artifacts/r-03/menu-${lang}-${theme}-${width}.png` });
      await page.keyboard.press("Escape");
      await expect(more).toBeFocused();
      await expect(more).toHaveAttribute("aria-expanded", "false");

      // "Nuevo registro" picks a partida and lands on its composer.
      await actions.getByRole("button", { name: t.project.newRegistro }).click();
      const sheet = page.getByRole("dialog", { name: t.project.newRegistro });
      const first = sheet.getByRole("link").first();
      await expect(first).toHaveAttribute("href", /^\/app\/partidas\/[^/#]+#composer$/);
      await sheet.getByRole("button", { name: t.project.panelClose }).click();
      await expect(sheet).toHaveCount(0);
      // Closing pops the sheet's history entry a tick later; navigating before
      // that lands would be cancelled by it.
      await page.waitForFunction(() => (history.state as { sheet?: boolean } | null)?.sheet !== true);

      // The Equipo tab holds the team, the assign form, the cover and the code.
      const strip = page.getByRole("navigation", { name: t.project.tabsLabel });
      await expect(strip.locator('[aria-current="page"]')).toHaveText(t.project.tabPartidas);
      await page.goto(`${base}/equipo`);
      await page.waitForLoadState("networkidle");
      await expect(strip.locator('[aria-current="page"]')).toHaveText(t.project.tabEquipo);
      await expect(page.getByRole("heading", { name: t.project.assignmentsTitle })).toBeVisible();
      await expect(page.getByRole("button", { name: t.project.changeCover })).toBeVisible();
      await expect(page.locator("#codigo img")).toBeVisible();
      await assertNoNativeFileInput(page, "equipo tab");
      await assertNoHorizontalOverflow(page, "equipo tab");
      await page.screenshot({ animations: "disabled", fullPage: true, path: `e2e/artifacts/r-03/equipo-${lang}-${theme}-${width}.png` });
      // The assign form shows while someone is left to assign; the demo obra
      // has its only resident assigned, so check the form on an unstaffed obra.
      await page.goto("/app/obras");
      const equipoHref = await page.getByRole("main").getByRole("link", { name: startsWith(EQUIPO_OBRA) }).first().getAttribute("href");
      await page.goto(`${equipoHref}/equipo`);
      await expect(page.getByRole("button", { name: t.project.assign, exact: true })).toBeVisible();
      await assertNoHorizontalOverflow(page, "equipo tab with the assign form");
    });
  }
}

test("no screen shows the browser's own file input", async ({ page }) => {
  await loginAs(page, "admin");
  const base = await obraPath(page);

  await page.goto("/app/obras");
  await page.waitForLoadState("networkidle");
  await page.getByText(dictionaries.es.dash.panelTitle, { exact: true }).click();
  await assertNoNativeFileInput(page, "obras");

  for (const path of ["/app/admin", `${base}/planos`, `${base}/solicitudes`]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await assertNoNativeFileInput(page, path);
  }
  await page.getByRole("button", { name: dictionaries.es.changes.new }).click();
  await expect(page.getByRole("dialog", { name: dictionaries.es.changes.new })).toBeVisible();
  await assertNoNativeFileInput(page, "new request sheet");

  await page.goto(base);
  const bloque = page.getByRole("link", { name: startsWith(BLOQUE) }).first();
  await page.goto((await bloque.getAttribute("href"))!);
  await page.waitForLoadState("networkidle");
  await assertNoNativeFileInput(page, "bloque workspace");
  await page.goto("/app");
  await page.goto(base);
  await page.getByRole("button", { name: dictionaries.es.project.newRegistro }).click();
  const href = await page.getByRole("dialog").getByRole("link").first().getAttribute("href");
  await page.goto(href!);
  await page.waitForLoadState("networkidle");
  await assertNoNativeFileInput(page, "partida page");
});
