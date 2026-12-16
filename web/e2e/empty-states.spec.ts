import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme, type Theme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";
import { escapeRe } from "./helpers/partida";

const OBRA = "R17 Vacio";
const langs: Lang[] = ["es", "en"];
const themes: Theme[] = ["dark", "light"];

/** The obra's card in the obras list, matched on its whole title. */
function obraCard(page: Page, name: string) {
  return page
    .locator("#dash-active-list .project-card")
    .filter({ has: page.locator(".repo-title", { hasText: new RegExp(`^${escapeRe(name)}$`) }) });
}

// Each variant owns one obra (named for its project, language and theme), so
// no two parallel workers ever create the same one, and a rerun reuses it.
async function openEmptyObra(page: Page, name: string, panelTitle: string, createLabel: string): Promise<string> {
  await page.goto("/app/obras");
  await page.waitForLoadState("networkidle");
  const card = obraCard(page, name);
  if ((await card.count()) === 0) {
    // "Nueva obra" opens the sheet; "Crear obra" submits it.
    await page.getByRole("button", { name: panelTitle, exact: true }).first().click();
    const sheet = page.getByRole("dialog", { name: panelTitle });
    await sheet.locator("#dash-name").fill(name);
    await sheet.getByRole("button", { name: createLabel }).click();
    await expect(card).toHaveCount(1, { timeout: 20_000 });
  }
  // Exactly one: a duplicate would mean the check above raced or leaked.
  await expect(card).toHaveCount(1);
  const link = card.locator("a.project-card-link");
  const href = await link.getAttribute("href");
  if (!href) throw new Error("empty obra has no href");
  await link.click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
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

      const href = await openEmptyObra(page, `${OBRA} ${info.project.name} ${lang} ${theme}`, t.dash.panelTitle, t.dash.create);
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
