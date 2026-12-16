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
    test(`R-15 request hold line and required marks (${lang}, ${theme})`, async ({ page }, info) => {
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
      await expect(obra).toBeVisible();
      const href = await obra.getAttribute("href");
      if (!href) throw new Error("obra has no href");
      await page.goto(`${href}/solicitudes`);
      await page.waitForLoadState("networkidle");

      const holds = page.locator(".cr-hold");
      if (await holds.count()) {
        await expect(holds.first()).toContainText(t.changes.holdNoDeadline.includes("plazo") ? /Sin plazo|Plazo|La tiene la gerencia|La resolvió|Cerrada sin nombre/ : /No deadline|Deadline|Held for management review|Resolved by|Closed with no resolver/);
        const blockLink = page.locator(".cr-links a").first();
        if (await blockLink.count()) {
          const target = await blockLink.getAttribute("href");
          expect(target ?? "").toMatch(/block=|\/app\/partidas\//);
        }
      }

      await page.getByRole("button", { name: t.changes.new }).click();
      const sheet = page.getByRole("dialog", { name: t.changes.new });
      await expect(sheet).toBeVisible();
      await expect(sheet.getByText(t.changes.requiredHelp)).toBeVisible();
      await expect(sheet.locator("abbr.cr-required").first()).toBeVisible();
      await expect(sheet.getByPlaceholder(t.changes.fieldTitle)).toBeVisible();

      const dir = path.join("e2e", "artifacts", "r-15");
      await mkdir(dir, { recursive: true });
      await page.screenshot({
        path: path.join(dir, `${info.project.name}-${lang}-${theme}.png`),
        fullPage: true,
      });
    });
  }
}
