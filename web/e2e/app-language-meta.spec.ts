import type { Page } from "@playwright/test";
import type { Lang } from "../src/i18n/dictionaries";
import { dictionaries } from "../src/i18n/dictionaries";
import { test, expect } from "./helpers/guards";
import { setLang } from "./helpers/prefs";

// R-22 (owner decision 4B): what the browser really receives, per language.

/** The manifest as Chromium itself fetched it: no cookies, its own cache. */
async function browserManifest(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const { url, data, errors } = await cdp.send("Page.getAppManifest");
  await cdp.detach();
  expect(errors).toEqual([]);
  return { url, manifest: JSON.parse(data ?? "{}") };
}

async function expectHead(page: Page, lang: Lang) {
  const t = dictionaries[lang].appMeta;
  await expect(page).toHaveTitle(t.title);
  // Browsers only read the install tags from <head>; Next would otherwise
  // stream request-time metadata into <body>.
  await expect(page.locator('head link[rel="manifest"]')).toHaveCount(1);
  await expect(page.locator('head meta[name="apple-mobile-web-app-title"]')).toHaveCount(1);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", t.description);
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute("content", "Raphel");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", `/manifest.webmanifest?lang=${lang}`);
  await expect(page.locator("html")).toHaveAttribute("lang", lang);
  await expect.poll(async () => (await browserManifest(page)).manifest.name).toBe(t.title);
  const { url, manifest } = await browserManifest(page);
  expect(url).toContain(`/manifest.webmanifest?lang=${lang}`);
  expect(manifest.description).toBe(t.description);
}

test("Spanish is the default with no cookie", async ({ page }) => {
  await page.goto("/login");
  await expectHead(page, "es");
});

for (const lang of ["es", "en"] as const) {
  test(`title, description and install name arrive in ${lang}`, async ({ page }) => {
    await setLang(page, lang);
    await page.goto("/login");
    await expectHead(page, lang);
  });
}

test("switching language updates them without a reload, and back again", async ({ page }) => {
  await page.goto("/login");
  await expectHead(page, "es");
  await page.getByRole("button", { name: "EN", exact: true }).click();
  await expectHead(page, "en");
  await page.getByRole("button", { name: "ES", exact: true }).click();
  await expectHead(page, "es");
});

test("a manifest request with no cookies still gets the language in its URL", async ({ playwright, baseURL }) => {
  const anonymous = await playwright.request.newContext({ baseURL });
  const en = await (await anonymous.get("/manifest.webmanifest?lang=en")).json();
  const plain = await (await anonymous.get("/manifest.webmanifest")).json();
  expect(en.name).toBe(dictionaries.en.appMeta.title);
  expect(plain.name).toBe(dictionaries.es.appMeta.title);
  await anonymous.dispose();
});
