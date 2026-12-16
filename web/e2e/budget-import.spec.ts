import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import * as XLSX from "xlsx";
import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme, type Theme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";
import { OBRA, selectPartida, startsWith } from "./helpers/partida";

const langs: Lang[] = ["es", "en"];
const themes: Theme[] = ["dark", "light"];

async function obraPath(page: Page): Promise<string> {
  await page.goto("/app/obras");
  await page.waitForLoadState("networkidle");
  const obra = page.getByRole("link", { name: startsWith(OBRA) }).first();
  await expect(obra).toBeVisible();
  const href = await obra.getAttribute("href");
  if (!href) throw new Error("obra has no href");
  return new URL(href, "http://localhost").pathname;
}

test("a manager imports a budget, reads it on the partida, and undoes it", async ({ page }) => {
  test.setTimeout(240_000);
  await loginAs(page, "admin");
  const dir = path.join("e2e/artifacts/q8");
  await mkdir(dir, { recursive: true });

  for (const lang of langs) {
    for (const theme of themes) {
      const t = dictionaries[lang];
      await setLang(page, lang);
      await setTheme(page, theme);
      const stamp = `${Date.now()}`;
      const bloque = `Q${stamp}`.slice(0, 31);
      const muro = `Muro ${stamp}`;
      const file = path.join(dir, `${bloque}.xlsx`);
      const book = XLSX.utils.book_new();
      const sheet = XLSX.utils.aoa_to_sheet([
        ["ITEM", "DESCRIPCION", "UD", "CANT"],
        ["1.01", muro, "m2", 12.5],
        ["1.02", `Piso ${stamp}`, "m2", 4],
        ["", "Total", "", 16.5],
      ]);
      XLSX.utils.book_append_sheet(book, sheet, bloque);
      await writeFile(file, XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer);

      const obra = await obraPath(page);
      await page.goto(obra);
      await page.waitForLoadState("networkidle");
      await page.locator("a.btn", { hasText: t.project.importBudget }).click();
      await expect(page.getByRole("heading", { name: t.budget.title })).toBeVisible();

      await page.locator('input[type="file"]').setInputFiles(file);
      await page.getByRole("button", { name: t.budget.reviewTitle }).click();
      await page.getByRole("button", { name: t.budget.confirm }).click();
      await expect(page.locator(".budget-import").getByRole("status")).toContainText("2");

      await page.goto(obra);
      await page.waitForLoadState("networkidle");
      await page.getByRole("link", { name: startsWith(bloque) }).first().click();
      await page.waitForLoadState("networkidle");
      await selectPartida(page, muro);
      await expect(page.getByRole("heading", { name: t.budget.blockTitle })).toBeVisible();
      await expect(page.getByText(muro).first()).toBeVisible();
      await expect(page.getByText("1.01").first()).toBeVisible();
      await expect(page.getByText("m2").first()).toBeVisible();
      await expect(page.getByText("12.5").first()).toBeVisible();

      await page.goto(`${obra}/importar`);
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: t.budget.undo }).click();
      await expect(page.locator(".budget-import").getByRole("status")).toHaveText(t.budget.undone);

      await page.goto(obra);
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("link", { name: startsWith(bloque) })).toHaveCount(0);
    }
  }
});
