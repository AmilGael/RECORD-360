import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme, type Theme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";

const OBRA = "R17 Vacio";
const langs: Lang[] = ["es", "en"];
const themes: Theme[] = ["dark", "light"];

async function openEmptyObra(page: Page, createLabel: string): Promise<string> {
  await page.goto("/app");
  await page.waitForLoadState("networkidle");
  const existing = page.getByRole("link", { name: OBRA });
  if (await existing.count()) {
    const href = await existing.first().getAttribute("href");
    if (!href) throw new Error("empty obra has no href");
    await existing.first().click();
    return href;
  }
  await page.locator("details.panel-create").evaluate((el: HTMLDetailsElement) => { el.open = true; });
  await page.locator("#dash-name").fill(OBRA);
  await page.locator("details.panel-create").getByRole("button", { name: createLabel }).click();
  const created = page.getByRole("link", { name: OBRA });
  await expect(created).toBeVisible({ timeout: 20_000 });
  const href = await created.getAttribute("href");
  if (!href) throw new Error("created obra has no href");
  await created.click();
  await expect(page.getByRole("heading", { name: OBRA })).toBeVisible();
  return href;
}

for (const lang of langs) {
  const t = dictionaries[lang];
  for (const theme of themes) {
    test(`R-17 empty states (${lang}, ${theme})`, async ({ page }, info) => {
      test.setTimeout(90_000);
      const phone = info.project.name === "phone";
      await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1440, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await setLang(page, lang);
      await setTheme(page, theme);
      await loginAs(page, "admin");

      const href = await openEmptyObra(page, t.dash.create);
      await expect(page.getByText(t.project.emptyBlocks)).toBeVisible();
      await expect(page.getByText(t.project.emptyBlocksHint)).toBeVisible();
      await expect(page.getByRole("button", { name: t.project.newBloque, exact: true })).toBeVisible();
      await expect(page.getByText(t.project.mediaEmpty)).toBeVisible();
      await expect(page.getByText(t.project.mediaEmptyHint)).toBeVisible();
      await expect(page.getByRole("link", { name: t.project.mediaEmptyAction })).toBeVisible();

      const dir = path.join("e2e", "artifacts", "r-17");
      await mkdir(dir, { recursive: true });
      const shot = { fullPage: true, caret: "initial" as const };
      await page.screenshot({ ...shot, path: path.join(dir, `obra-${info.project.name}-${lang}-${theme}.png`) });

      // The files action leaves the overview for a workspace, which explains
      // itself and offers one "Nueva partida".
      await page.getByRole("link", { name: t.project.mediaEmptyAction }).click();
      await expect(page).toHaveURL(/[?&]block=/);
      await expect(page.getByText(t.project.emptyBlockTitle)).toBeVisible();
      await expect(page.getByText(t.project.emptyBlockHint)).toBeVisible();
      await expect(page.getByRole("button", { name: t.project.newPartidaButton, exact: true })).toHaveCount(1);
      await page.screenshot({ ...shot, path: path.join(dir, `bloque-${info.project.name}-${lang}-${theme}.png`) });

      await page.goto(`${href}/solicitudes`);
      await expect(page.getByText(t.changes.empty)).toBeVisible();
      await expect(page.getByText(t.changes.emptyHint)).toBeVisible();
      await expect(page.getByRole("button", { name: t.changes.new })).toHaveCount(1);
      await page.screenshot({ ...shot, path: path.join(dir, `solicitudes-${info.project.name}-${lang}-${theme}.png`) });
    });
  }
}
