import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";
import { BLOQUE, OBRA, fillReminder, follow, sdLocalInput, startsWith, type T } from "./helpers/partida";
import { pickRadio } from "./helpers/radio";

// The three create forms (Nueva solicitud, Nueva partida, Nuevo bloque) open
// in the side sheet behind a button and close it once the record is created.
// Writes: one solicitud and one partida in bloque Sala per run; the throwaway
// bloque is closed, checked, reopened and deleted again.

const langs: Lang[] = ["es", "en"];

async function obraPath(page: Page): Promise<string> {
  await page.goto("/app/obras");
  await follow(page, startsWith(OBRA));
  return new URL(page.url()).pathname;
}

/** The bloque card keeps Cerrar, Reabrir and Borrar in its Más acciones menu. */
async function openMenu(card: Locator, dict: T) {
  const trigger = card.getByRole("button", { name: dict.project.moreActions, exact: true });
  if (await trigger.getAttribute("aria-expanded") !== "true") await trigger.click();
}

const dialog = (page: Page, name: string) => page.getByRole("dialog", { name });

/** Waits for a server-action POST to answer. */
function actionAnswer(page: Page) {
  return page.waitForResponse((r) => r.request().method() === "POST" && Boolean(r.request().headers()["next-action"]));
}

for (const lang of langs) {
  const t: T = dictionaries[lang];

  test(`Nueva solicitud opens in a sheet; the list stays on the page (${lang})`, async ({ page }) => {
    await page.context().grantPermissions(["geolocation"]);
    await page.context().setGeolocation({ latitude: 18.4861, longitude: -69.9312 });
    await setLang(page, lang);
    await loginAs(page, "admin");
    const base = await obraPath(page);
    await page.goto(`${base}/solicitudes`);
    await page.waitForLoadState("networkidle");

    // The form is not on the page until asked for; the list is.
    await expect(page.locator('input[name="title"]')).toHaveCount(0);
    await page.getByRole("button", { name: t.changes.new }).click();
    const sheet = dialog(page, t.changes.new);
    await expect(sheet).toBeVisible();

    const title = `Solicitud en hoja ${lang} ${Date.now()}`;
    await pickRadio(sheet, t.requests.kindChange);
    await pickRadio(sheet, t.requests.severityImportant);
    await sheet.getByPlaceholder(t.changes.fieldTitle).fill(title);
    await sheet.getByRole("combobox", { name: t.changes.fieldPartidas }).click();
    await sheet.getByRole("option", { name: BLOQUE }).click();
    await sheet.getByRole("combobox", { name: t.changes.fieldPartidas }).click();
    await fillReminder(sheet, sdLocalInput(2));
    await expect(sheet.getByText(t.gps.ready)).toBeVisible({ timeout: 15_000 });
    const submit = sheet.getByRole("button", { name: t.changes.new });
    await expect(submit).toBeEnabled();
    const answered = actionAnswer(page);
    await submit.click();
    expect((await answered).status()).toBeLessThan(500);

    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole("link", { name: new RegExp(title) })).toBeVisible({ timeout: 20_000 });
  });

  test(`Nueva solicitud preserves title and description when submitted without a bloque (${lang})`, async ({ page }) => {
    await page.context().grantPermissions(["geolocation"]);
    await page.context().setGeolocation({ latitude: 18.4861, longitude: -69.9312 });
    await setLang(page, lang);
    await loginAs(page, "admin");
    const base = await obraPath(page);
    await page.goto(`${base}/solicitudes`);
    await page.waitForLoadState("networkidle");

    await page.getByRole("button", { name: t.changes.new }).click();
    const sheet = dialog(page, t.changes.new);
    await expect(sheet).toBeVisible();

    const title = `Solicitud sin bloque ${lang}`;
    const description = `Detalle preservado tras error ${lang}`;
    await pickRadio(sheet, t.requests.kindChange);
    await pickRadio(sheet, t.requests.severityImportant);
    await sheet.getByPlaceholder(t.changes.fieldTitle).fill(title);
    await sheet.getByPlaceholder(t.changes.fieldDescription).fill(description);
    await fillReminder(sheet, sdLocalInput(2));
    await expect(sheet.getByText(t.gps.ready)).toBeVisible({ timeout: 15_000 });

    const submit = sheet.getByRole("button", { name: t.changes.new });
    await expect(submit).toBeEnabled();
    await submit.click();

    await expect(sheet.getByRole("alert")).toHaveText(t.serverErrors.segmentRequired);
    await expect(sheet.getByPlaceholder(t.changes.fieldTitle)).toHaveValue(title);
    await expect(sheet.getByPlaceholder(t.changes.fieldDescription)).toHaveValue(description);
    await expect(sheet).toBeVisible();
  });

  test(`Nueva partida opens in a sheet and creates the partida (${lang})`, async ({ page }) => {
    await setLang(page, lang);
    await loginAs(page, "admin");
    await obraPath(page);
    await follow(page, startsWith(BLOQUE));
    await expect(page.locator(`input[placeholder="${t.project.newPartida}"]`)).toHaveCount(0);

    await page.getByRole("button", { name: t.project.newPartidaButton, exact: true }).click();
    const sheet = dialog(page, t.project.newPartidaButton);
    await expect(sheet).toBeVisible();
    const name = `Partida en hoja ${lang} ${Date.now()}`;
    await sheet.getByPlaceholder(t.project.newPartida).fill(name);
    const answered = actionAnswer(page);
    await sheet.getByRole("button", { name: t.project.add, exact: true }).click();
    expect((await answered).status()).toBe(200);

    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole("button", { name: startsWith(name) }).first()).toBeVisible({ timeout: 20_000 });
  });

  test(`Nuevo bloque opens in a sheet; a closed bloque offers no Nueva partida (${lang})`, async ({ page }) => {
    await setLang(page, lang);
    await loginAs(page, "admin");
    const base = await obraPath(page);

    await page.getByRole("button", { name: t.project.newBloque, exact: true }).click();
    const sheet = dialog(page, t.project.newBloque);
    await expect(sheet).toBeVisible();
    const name = `Bloque hoja ${lang} ${Date.now()}`;
    await sheet.getByPlaceholder(t.project.newSegment).fill(name);
    const created = actionAnswer(page);
    await sheet.getByRole("button", { name: t.project.add, exact: true }).click();
    expect((await created).status()).toBe(200);
    await expect(sheet).toHaveCount(0);

    const card = page.locator(".bloque-card").filter({ hasText: name });
    await expect(card).toBeVisible({ timeout: 20_000 });
    try {
      // Close it, then its workspace keeps the existing no-create message.
      const closed = actionAnswer(page);
      await openMenu(card, t);
      await card.getByRole("button", { name: t.lifecycle.closeBlock }).click();
      expect((await closed).status()).toBe(200);
      await expect(card.getByText(t.lifecycle.blockClosed)).toBeVisible();
      await follow(page, startsWith(name));
      await expect(page.getByText(t.lifecycle.blockClosedNoCreate)).toBeVisible();
      await expect(page.getByRole("button", { name: t.project.newPartidaButton, exact: true })).toHaveCount(0);
    } finally {
      await page.goto(base);
      await page.waitForLoadState("networkidle");
      await openMenu(card, t);
      const reopen = card.getByRole("button", { name: t.lifecycle.reopenBlock });
      if (await reopen.count()) {
        const reopened = actionAnswer(page);
        await reopen.click();
        await reopened;
      }
      await openMenu(card, t);
      await card.getByRole("button", { name: t.project.deleteBloque }).click();
      // Deleting asks in a confirm dialog; its confirm button repeats the action.
      await dialog(page, t.project.deleteBloque).getByRole("button", { name: t.project.deleteBloque, exact: true }).click();
      await expect(page.locator(".bloque-card").filter({ hasText: name })).toHaveCount(0, { timeout: 20_000 });
    }
  });

  test(`Nueva partida in a bloque closed meanwhile shows the reason in the sheet (${lang})`, async ({ page, context }) => {
    await setLang(page, lang);
    await loginAs(page, "admin");
    const base = await obraPath(page);

    await page.getByRole("button", { name: t.project.newBloque, exact: true }).click();
    const bloqueSheet = dialog(page, t.project.newBloque);
    const name = `Bloque cerrado ${lang} ${Date.now()}`;
    await bloqueSheet.getByPlaceholder(t.project.newSegment).fill(name);
    const created = actionAnswer(page);
    await bloqueSheet.getByRole("button", { name: t.project.add, exact: true }).click();
    expect((await created).status()).toBe(200);
    const card = page.locator(".bloque-card").filter({ hasText: name });
    await expect(card).toBeVisible({ timeout: 20_000 });

    try {
      await follow(page, startsWith(name));
      await page.getByRole("button", { name: t.project.newPartidaButton, exact: true }).click();
      const sheet = dialog(page, t.project.newPartidaButton);
      await expect(sheet).toBeVisible();
      await sheet.getByPlaceholder(t.project.newPartida).fill(`Partida tardía ${lang} ${Date.now()}`);

      // Someone else closes the bloque while the sheet is open.
      const other = await context.newPage();
      await other.goto(base);
      await other.waitForLoadState("networkidle");
      const otherCard = other.locator(".bloque-card").filter({ hasText: name });
      const closed = actionAnswer(other);
      await openMenu(otherCard, t);
      await otherCard.getByRole("button", { name: t.lifecycle.closeBlock }).click();
      expect((await closed).status()).toBe(200);
      await other.close();

      const answered = actionAnswer(page);
      await sheet.getByRole("button", { name: t.project.add, exact: true }).click();
      expect((await answered).status()).toBe(200);
      // The refusal is a sentence in the sheet, not the error page.
      await expect(sheet.getByRole("alert")).toHaveText(t.serverErrors.blockClosedCreate);
      await expect(sheet).toBeVisible();
      await expect(page.getByText(t.errors.title)).toHaveCount(0);
    } finally {
      await page.goto(base);
      await page.waitForLoadState("networkidle");
      await openMenu(card, t);
      const reopen = card.getByRole("button", { name: t.lifecycle.reopenBlock });
      if (await reopen.count()) {
        const reopened = actionAnswer(page);
        await reopen.click();
        await reopened;
      }
      await openMenu(card, t);
      await card.getByRole("button", { name: t.project.deleteBloque }).click();
      // Deleting asks in a confirm dialog; its confirm button repeats the action.
      await dialog(page, t.project.deleteBloque).getByRole("button", { name: t.project.deleteBloque, exact: true }).click();
      await expect(page.locator(".bloque-card").filter({ hasText: name })).toHaveCount(0, { timeout: 20_000 });
    }
  });
}
