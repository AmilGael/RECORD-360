import type { Page, TestInfo } from "@playwright/test";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme, type Theme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";
import { escapeRe, fillAndSubmit, openTestPartida, resolvePendingRow } from "./helpers/partida";

// Q2: typed reminder times and displayed times follow America/Santo_Domingo
// whatever zone the browser is in. Every registro written here goes to ONE
// partida ("Pruebas automáticas" in bloque Sala of the demo obra) so the demo
// partidas stay clean; each test resolves the reminder it created.
// Run: E2E_PROD=1 npx playwright test e2e/app-timezone.spec.ts --workers=1

const SD = "America/Santo_Domingo";
const langs: Lang[] = ["es", "en"];
const themes: Theme[] = ["dark", "light"];

const shot = (name: string, info: TestInfo) => `e2e/artifacts/app-timezone/${name}-${info.project.name}.png`;

test.beforeEach(async ({ page }, info) => {
  if (info.project.name === "desktop") await page.setViewportSize({ width: 1440, height: 900 });
});

/** Wall-clock parts of an instant in a zone. */
function wall(instant: Date, tz: string) {
  const p: Record<string, string> = {};
  for (const { type, value } of new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(instant)) p[type] = value;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** The UTC instant of a wall time in a zone, from the zone's offset at that moment. */
function wallInstant(date: string, time: string, tz: string): Date {
  const guess = new Date(`${date}T${time}:00Z`);
  const offsetName = new Intl.DateTimeFormat("en", { timeZone: tz, timeZoneName: "longOffset" })
    .formatToParts(guess).find((p) => p.type === "timeZoneName")!.value; // "GMT+02:00" or "GMT"
  const offset = offsetName === "GMT" ? "+00:00" : offsetName.slice(3);
  return new Date(`${date}T${time}:00${offset}`);
}

/** How a record time must read in Santo Domingo, e.g. "18 oct 2026, 9:00 a. m.". */
function sdText(instant: Date, lang: Lang): RegExp {
  const s = new Intl.DateTimeFormat(lang, {
    timeZone: SD, year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hourCycle: "h12",
  }).format(instant);
  // Intl may put narrow no-break spaces before AM/PM; match any whitespace.
  return new RegExp(escapeRe(s).replace(/\s/g, "\\s"));
}

function dayPeriod(lang: Lang): RegExp {
  return lang === "es" ? /\b\d{1,2}:\d{2}\s[ap]\.\sm\./ : /\b\d{1,2}:\d{2}\s[AP]M/;
}

async function submitRegistro(page: Page, t: (typeof dictionaries)["es"], text: string, reminder: string): Promise<void> {
  await fillAndSubmit(page, t, text, reminder);
  const captured = new RegExp(`${escapeRe(t.composer.savedOnDevice)}|${escapeRe(t.composer.savedSealed)}`);
  await expect(page.getByRole("status").filter({ hasText: captured })).toBeVisible();
}

/** Finds the reminder on the pending queue, checks its due time, then resolves it. */
async function checkAndResolvePending(page: Page, t: (typeof dictionaries)["es"], text: string, due: RegExp, name: string, info: TestInfo) {
  await page.goto("/app/pending?kind=reminder");
  await page.waitForLoadState("networkidle");
  const row = page.locator(".row").filter({ hasText: text });
  await expect(row).toBeVisible();
  await expect(row).toContainText(`${t.pendingWork.dueLabel}:`);
  await expect(row).toContainText(due);
  await expect(row).not.toContainText("GMT-4");
  await page.screenshot({ path: shot(name, info), fullPage: true });
  await resolvePendingRow(page, t, row);
  // A fresh load proves the resolution persisted, not just the optimistic removal.
  await page.reload();
  await expect(page.locator(".row").filter({ hasText: text })).toHaveCount(0);
}

async function prepare(page: Page, lang: Lang, theme: Theme = "dark") {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setLang(page, lang);
  await setTheme(page, theme);
}

test.describe("browser in Santo Domingo", () => {
  test.use({ timezoneId: SD });

  for (const lang of langs) {
    const t = dictionaries[lang];

    test(`a reminder 2 h ahead keeps its Santo Domingo time (${lang})`, async ({ page }, info) => {
      await prepare(page, lang);
      await loginAs(page, "resident");
      await openTestPartida(page, t);
      const typed = wall(new Date(Date.now() + 2 * 3_600_000), SD);
      const text = `TZ e2e online ${lang} ${info.project.name} ${Date.now()}`;
      await submitRegistro(page, t, text, `${typed.date}T${typed.time}`);
      const card = page.locator(".card").filter({ hasText: text }).filter({ hasText: "HASH" });
      await expect(card).toContainText(dayPeriod(lang));
      await expect(card).not.toContainText("GMT-4");
      await checkAndResolvePending(page, t, text, sdText(wallInstant(typed.date, typed.time, SD), lang), `sd-online-${lang}`, info);
    });

    test(`an offline reminder syncs with the same typed time (${lang})`, async ({ page, context }, info) => {
      await prepare(page, lang);
      await loginAs(page, "resident");
      await openTestPartida(page, t);
      const typed = wall(new Date(Date.now() + 2 * 3_600_000), SD);
      const text = `TZ e2e offline ${lang} ${info.project.name} ${Date.now()}`;
      await context.setOffline(true);
      await submitRegistro(page, t, text, `${typed.date}T${typed.time}`);
      await expect(page.getByText(t.offlineCapture.pendingOne).first()).toBeVisible();
      await context.setOffline(false);
      await expect(page.locator(".card").filter({ hasText: text }).filter({ hasText: "HASH" })).toContainText(dayPeriod(lang), { timeout: 30_000 });
      await checkAndResolvePending(page, t, text, sdText(wallInstant(typed.date, typed.time, SD), lang), `sd-offline-${lang}`, info);
    });
  }
});

test.describe("browser in Madrid", () => {
  test.use({ timezoneId: "Europe/Madrid" });

  for (const lang of langs) {
    const t = dictionaries[lang];

    test(`typing 15:00 Madrid time shows the Santo Domingo equivalent (${lang})`, async ({ page }, info) => {
      await prepare(page, lang);
      await loginAs(page, "resident");
      await openTestPartida(page, t);
      const tomorrow = wall(new Date(Date.now() + 24 * 3_600_000), "Europe/Madrid").date;
      const instant = wallInstant(tomorrow, "15:00", "Europe/Madrid");
      // While Madrid is on summer time (UTC+2) 15:00 there is 09:00 in Santo Domingo.
      if (wall(instant, "UTC").time === "13:00") expect(wall(instant, SD).time).toBe("09:00");
      const text = `TZ e2e madrid ${lang} ${info.project.name} ${Date.now()}`;
      await submitRegistro(page, t, text, `${tomorrow}T15:00`);
      // "Saved" means queued on the device; leaving before the upload lands
      // would only defer it to the next page load.
      await expect(page.locator(".card").filter({ hasText: text }).filter({ hasText: "HASH" })).toContainText(dayPeriod(lang));
      await checkAndResolvePending(page, t, text, sdText(instant, lang), `madrid-${lang}`, info);
    });
  }
});

test.describe("record cards and notifications", () => {
  test.use({ timezoneId: "Asia/Tokyo" });

  for (const lang of langs) {
    for (const theme of themes) {
      const t = dictionaries[lang];

      test(`show localized times without offsets (${lang}, ${theme})`, async ({ page }, info) => {
        await prepare(page, lang, theme);
        await loginAs(page, "admin");
        await page.goto("/app/notifications?lane=activity");
        await expect(page.getByRole("heading", { level: 1, name: t.notifications.title })).toBeVisible();
        // A screenshot taken before hydration edits input styles and React reports a mismatch.
        await page.waitForLoadState("networkidle");
        const firstTime = page.locator(".row").first().locator("p.text-steel").last();
        await expect(firstTime).toContainText(dayPeriod(lang));
        await expect(firstTime).not.toContainText("GMT-4");
        await page.screenshot({ path: shot(`notifications-${lang}-${theme}`, info), fullPage: true });

        await openTestPartida(page, t);
        const firstCard = page.locator(".card").filter({ hasText: "HASH" }).first();
        await expect(firstCard).toContainText(dayPeriod(lang));
        await expect(firstCard).not.toContainText("GMT-4");
        const width = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(width, "no horizontal scroll").toBeLessThanOrEqual(0);
        await page.screenshot({ path: shot(`partida-cards-${lang}-${theme}`, info), fullPage: true });
      });
    }
  }
});
