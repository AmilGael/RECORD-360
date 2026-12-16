import { mkdir } from "node:fs/promises";
import path from "node:path";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { waitForHydration } from "./helpers/hydration";
import { setLang, setTheme, type Theme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";
import { OBRA, follow, openTestPartida, startsWith } from "./helpers/partida";

// R-18: Spanish date fields read day-first and "4:42 p. m.". English keeps
// the native control. Neither path submits a display string.

const langs: Lang[] = ["es", "en"];
const themes: Theme[] = ["dark", "light"];
const DATE_PLACEHOLDER = "dd/mm/aaaa";
const TIME_PLACEHOLDER = "dd/mm/aaaa, 4:42 p. m.";

for (const lang of langs) {
  const t = dictionaries[lang];
  for (const theme of themes) {
    test(`R-18 date fields (${lang}, ${theme})`, async ({ page }, info) => {
      test.setTimeout(180_000);
      const phone = info.project.name === "phone";
      await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1440, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await setLang(page, lang);
      await setTheme(page, theme);
      await loginAs(page, "admin");

      const dir = path.join("e2e", "artifacts", "r-18");
      await mkdir(dir, { recursive: true });
      const shot = { fullPage: true, caret: "initial" as const };
      const name = `${info.project.name}-${lang}-${theme}`;

      await page.goto("/app/notifications");
      await page.waitForLoadState("networkidle");
      const filters = page.getByRole("button", { name: t.notifications.filters.sheetTitle });
      const from = page.getByLabel(t.notifications.filters.fromLabel);
      if (await filters.isVisible()) {
        // One tap once the toggle is hydrated must open it; a second tap is
        // never needed, so a lost first tap fails here as the bug it is.
        await waitForHydration(filters);
        await expect(filters).toBeEnabled();
        await filters.click();
        await expect(filters).toHaveAttribute("aria-expanded", "true");
      }
      await expect(from).toBeVisible();
      if (lang === "es") {
        await expect(from).toHaveAttribute("placeholder", DATE_PLACEHOLDER);
        await from.fill("02/12/2026");
        await from.blur();
        await expect(from).toHaveValue("02/12/2026");
        await expect(page.locator('input[type="hidden"][name="from"]')).toHaveValue("2026-12-02");
      } else {
        await expect(from).toHaveAttribute("type", "date");
      }
      await page.screenshot({ ...shot, path: path.join(dir, `notifications-${name}.png`) });

      await page.goto("/app/obras");
      await follow(page, startsWith(OBRA));
      const obra = new URL(page.url()).pathname;

      await page.goto(`${obra}/informes`);
      const periodFrom = page.getByLabel(t.informes.from);
      await expect(periodFrom).toBeVisible();
      if (lang === "es") {
        await expect(periodFrom).toHaveAttribute("placeholder", DATE_PLACEHOLDER);
        await periodFrom.fill("2/12/2026");
        await periodFrom.blur();
        await expect(periodFrom).toHaveValue("02/12/2026");
        await expect(page.locator('input[type="hidden"][name="from"]')).toHaveValue("2026-12-02");
      } else {
        await expect(periodFrom).toHaveAttribute("type", "date");
      }
      await page.screenshot({ ...shot, path: path.join(dir, `informes-${name}.png`) });

      await page.goto(`${obra}/solicitudes`);
      await page.waitForLoadState("networkidle");
      const openRequest = page.getByRole("button", { name: t.changes.new });
      const sheet = page.getByRole("dialog", { name: t.changes.new });
      await expect(openRequest).toBeVisible();
      // One tap once the trigger is hydrated must open the sheet; no retry,
      // so a lost first tap fails here as the bug it is.
      await waitForHydration(openRequest);
      await openRequest.click();
      await expect(sheet).toBeVisible();
      const requestWhen = sheet.getByLabel(t.changes.fieldReminder);
      await expect(requestWhen).toBeVisible();
      if (lang === "es") {
        await expect(requestWhen).toHaveAttribute("placeholder", TIME_PLACEHOLDER);
        await requestWhen.fill("2026-12-02T16:42");
        await requestWhen.blur();
        await expect(requestWhen).toHaveValue("02/12/2026, 4:42 p. m.");
        await expect(sheet.locator('input[type="hidden"][name="reminderDueAt"]')).toHaveValue("2026-12-02T16:42");
      } else {
        await expect(requestWhen).toHaveAttribute("type", "datetime-local");
      }
      await page.screenshot({ ...shot, path: path.join(dir, `solicitud-${name}.png`) });

      await openTestPartida(page, t);
      const logWhen = page.locator("#composer").getByLabel(t.composer.reminder);
      await expect(logWhen).toBeVisible();
      if (lang === "es") {
        await expect(logWhen).toHaveAttribute("placeholder", TIME_PLACEHOLDER);
        await logWhen.fill("02/12/2026, 4:42 a. m.");
        await logWhen.blur();
        await expect(logWhen).toHaveValue("02/12/2026, 4:42 a. m.");
        await expect(page.locator('#composer input[type="hidden"][name="reminderDueAt"]')).toHaveValue("2026-12-02T04:42");
      } else {
        await expect(logWhen).toHaveAttribute("type", "datetime-local");
      }
      await page.screenshot({ ...shot, path: path.join(dir, `registro-${name}.png`) });
    });
  }
}
