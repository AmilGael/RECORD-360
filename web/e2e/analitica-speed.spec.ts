import { mkdir } from "node:fs/promises";
import path from "node:path";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme, type Theme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";
import { OBRA, startsWith } from "./helpers/partida";

const langs: Lang[] = ["es", "en"];
const themes: Theme[] = ["dark", "light"];

for (const lang of langs) {
  const t = dictionaries[lang];

  for (const theme of themes) {
    test(`R-16 analytics tiles lead and reports stream (${lang}, ${theme})`, async ({ page }, info) => {
      test.setTimeout(120_000);
      const phone = info.project.name === "phone";
      await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1440, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await setLang(page, lang);
      await setTheme(page, theme);
      await loginAs(page, "admin");

      await page.goto("/app/obras");
      await page.waitForLoadState("networkidle");
      const obra = page.getByRole("link", { name: startsWith(OBRA) }).first();
      const href = await obra.getAttribute("href");
      if (!href) throw new Error("obra has no href");

      await page.goto(`${href}/analitica`);
      const progress = page.getByText(t.project.analiticaGeneral).first();
      await expect(progress).toBeVisible();
      await expect(page.getByText(lang === "es" ? /Actualizado hace/ : /Updated /).first()).toBeVisible();
      await expect(page.getByRole("heading", { name: t.project.analitica.weeklyTitle })).toBeVisible({ timeout: 20_000 });

      const started = Date.now();
      await page.reload();
      await expect(progress).toBeVisible();
      expect(Date.now() - started).toBeLessThan(2_000);

      const dir = path.join("e2e", "artifacts", "r-16");
      await mkdir(dir, { recursive: true });
      // caret: "initial" keeps Playwright from writing caret-color onto inputs
      // while the page is still hydrating.
      const shot = { fullPage: true, caret: "initial" as const };
      await page.screenshot({ ...shot, path: path.join(dir, `analitica-${info.project.name}-${lang}-${theme}.png`) });

      await page.goto(`${href}/informes`);
      await expect(page.getByText(t.informes.reportSection)).toBeVisible();
      await expect(page.getByText(lang === "es" ? /Actualizado hace/ : /Updated /).first()).toBeVisible({ timeout: 20_000 });
      await page.screenshot({ ...shot, path: path.join(dir, `informes-${info.project.name}-${lang}-${theme}.png`) });
    });
  }
}

test("R-16 the updated line counts minutes while the page stays open", async ({ page }) => {
  const t = dictionaries.es;
  await page.clock.install();
  await setLang(page, "es");
  await loginAs(page, "admin");
  await page.goto("/app/obras");
  const href = await page.getByRole("link", { name: startsWith(OBRA) }).first().getAttribute("href");
  if (!href) throw new Error("obra has no href");

  for (const tab of ["analitica", "informes"] as const) {
    await page.goto(`${href}/${tab}`);
    await page.waitForLoadState("networkidle");
    const copy = tab === "analitica" ? t.project.analitica : t.informes;
    await expect(page.getByText(copy.updatedJustNow)).toBeVisible();
    await expect(async () => {
      await page.clock.fastForward("05:00");
      await expect(page.getByText(/Actualizado hace \d+ min/)).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 20_000 });
  }
});
