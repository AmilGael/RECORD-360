import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { BLOQUE, OBRA, follow, openTestPartida, startsWith } from "./helpers/partida";
import { setLang } from "./helpers/prefs";
import { dictionaries } from "../src/i18n/dictionaries";

// R-29: a date field holds a text box, a picker button and a native input, so
// a <label> around it names three controls at once. It must use htmlFor.
const t = dictionaries.es;

/** Dates are checked through their own label, which must point at the text box. */
async function expectDateLabels(page: Page, scope: string, where: string, count: number) {
  const fields = page.locator(`${scope} .date-field > input[type="text"]`);
  await expect(fields, where).toHaveCount(count);
  const bad = await fields.evaluateAll((inputs) =>
    (inputs as HTMLInputElement[])
      .filter((input) => input.closest("label") !== null || (input.labels?.length ?? 0) !== 1)
      .map((input) => input.name || input.dataset.localDate || input.dataset.localDatetime || "?"),
  );
  expect(bad, `${where}: date boxes without their own htmlFor label`).toEqual([]);
}

test("R-29 date fields are labeled by id, not wrapped", async ({ page }) => {
  test.setTimeout(180_000);
  await setLang(page, "es");
  await loginAs(page, "admin");

  await page.goto("/app/notifications");
  await expectDateLabels(page, ".filters-sheet", "notifications", 2);

  await page.goto("/app/obras");
  await follow(page, startsWith(OBRA));
  const obra = new URL(page.url()).pathname;
  await follow(page, startsWith(BLOQUE));
  await expectDateLabels(page, ".partida-filter-bar", "partida filters", 2);

  await page.goto(`${obra}/informes`);
  await expectDateLabels(page, "main", "informes", 2);

  await openTestPartida(page, t);
  await expectDateLabels(page, "#composer", "composer", 1);
});
