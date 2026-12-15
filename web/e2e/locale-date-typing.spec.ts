import { test, expect } from "./helpers/guards";
import type { Locator, Page } from "@playwright/test";
import { loginAs } from "./helpers/auth";
import { setLang } from "./helpers/prefs";
import { dictionaries } from "../src/i18n/dictionaries";
import { BLOQUE, OBRA, follow, openTestPartida, startsWith } from "./helpers/partida";

// R-18: the Spanish fields must be usable from a phone's numeric keypad, which
// has digits only, and must offer the native picker.

const t = dictionaries.es;
const OPEN = "Abrir calendario";

/** Digits one by one, the way a numeric keypad sends them. */
async function keypad(field: Locator, digits: string): Promise<void> {
  await expect(field).toBeVisible();
  // Typing before hydration is lost; retry until the mask answers.
  await expect(async () => {
    await field.fill("");
    await field.pressSequentially(digits);
    await expect(field).toHaveValue(/\//, { timeout: 500 });
  }).toPass({ timeout: 30_000 });
}

async function spyOnPicker(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { pickerOpened: string[] };
    w.pickerOpened = [];
    HTMLInputElement.prototype.showPicker = function showPicker() {
      w.pickerOpened.push(this.type);
    };
  });
}

const opened = (page: Page) => page.evaluate(() => (window as unknown as { pickerOpened: string[] }).pickerOpened);

test.beforeEach(async ({ page }) => {
  await setLang(page, "es");
  await spyOnPicker(page);
  await loginAs(page, "admin");
});

test("R-18 a date is typed with digits only or picked", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/app/obras");
  await follow(page, startsWith(OBRA));
  const obra = new URL(page.url()).pathname;
  await page.goto(`${obra}/informes`);
  await page.waitForLoadState("networkidle");

  const from = page.getByLabel(t.informes.from);
  const hidden = page.locator('input[type="hidden"][name="from"]');
  await keypad(from, "02122026");
  await expect(from).toHaveValue("02/12/2026");
  await expect(hidden).toHaveValue("2026-12-02");

  const field = page.locator(".date-field").filter({ has: from });
  await field.getByRole("button", { name: OPEN }).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => opened(page)).toContain("date");
  await field.locator('input[type="date"]').fill("2026-03-09");
  await expect(from).toHaveValue("09/03/2026");
  await expect(hidden).toHaveValue("2026-03-09");
});

test("R-18 a time is typed with digits, blanks fail required", async ({ page }) => {
  test.setTimeout(180_000);
  await openTestPartida(page, t);
  const composer = page.locator("#composer");
  const when = composer.getByLabel(t.composer.reminder, { exact: true });
  const hidden = composer.locator('input[type="hidden"][name="reminderDueAt"]');
  await keypad(when, "021220301642");
  await expect(when).toHaveValue("02/12/2030, 16:42");
  await expect(hidden).toHaveValue("2030-12-02T16:42");
  await when.blur();
  await expect(when).toHaveValue("02/12/2030, 4:42 p. m.");
  await when.fill("02/12/2030 5 pm");
  await expect(hidden).toHaveValue("2030-12-02T17:00");

  await composer.locator('input[type="datetime-local"]').fill("2030-01-05T08:30");
  await expect(when).toHaveValue("05/01/2030, 8:30 a. m.");
  await expect(hidden).toHaveValue("2030-01-05T08:30");

  await page.goto(page.url().replace(/\/app\/.*$/, "/app/obras"));
  await follow(page, startsWith(OBRA));
  await page.goto(`${new URL(page.url()).pathname}/solicitudes`);
  await page.waitForLoadState("networkidle");
  const sheet = page.getByRole("dialog", { name: t.changes.new });
  await expect(async () => {
    await page.getByRole("button", { name: t.changes.new }).click();
    await expect(sheet).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  const required = sheet.getByLabel(t.changes.fieldReminder);
  await required.fill("   ");
  expect(await required.evaluate((el) => (el as HTMLInputElement).checkValidity())).toBe(false);
});

test("R-18 the partida date filters take digits", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/app/obras");
  await follow(page, startsWith(OBRA));
  await follow(page, startsWith(BLOQUE));
  await page.locator(".partida-filter-bar .ui-disclosure-trigger").first().click();
  const from = page.locator('[data-local-date="ffrom"]');
  await keypad(from, "05012026");
  await expect(from).toHaveValue("05/01/2026");
  await expect(page.locator('input[type="hidden"][name="ffrom"]')).toHaveValue("2026-01-05");
});
