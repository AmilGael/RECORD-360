import PDFDocument from "pdfkit";
import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang } from "./helpers/prefs";
import { dictionaries } from "../src/i18n/dictionaries";
import { OBRA, follow, startsWith } from "./helpers/partida";

// R-14: zoom really enlarges, the viewer (not the page) scrolls, and a long
// set is drawn page by page. Files are served by interception: no rows added.

const t = dictionaries.es;

function manyPages(count: number): Promise<Buffer> {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: [1200, 900], margin: 0 });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    for (let i = 0; i < count; i++) {
      if (i) doc.addPage();
      doc.rect(40, 40, 1120, 820).fill("#336699");
    }
    doc.end();
  });
}

async function openPlanos(page: Page): Promise<void> {
  await setLang(page, "es");
  await loginAs(page, "admin");
  await page.goto("/app/obras");
  await follow(page, startsWith(OBRA));
  await page.goto(`${new URL(page.url()).pathname}/planos`);
  await page.waitForLoadState("networkidle");
}

async function openCard(page: Page, name: RegExp) {
  const viewer = page.locator(".plano-viewer");
  await expect(async () => {
    await page.getByRole("button", { name }).first().click();
    await expect(viewer).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  return viewer;
}

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

async function zoomToMax(page: Page): Promise<void> {
  const zoomIn = page.getByRole("button", { name: t.planos.zoomIn });
  while (await zoomIn.isEnabled()) await zoomIn.click();
  await expect(page.locator(".plano-viewer-zoom")).toContainText("300%");
}

test("R-14 zoom enlarges a long PDF inside the viewer and no page is lost", async ({ page }) => {
  test.setTimeout(180_000);
  const body = await manyPages(35);
  await openPlanos(page);
  await page.route(/\/api\/media\/.*\.pdf$/, (route) => route.fulfill({ contentType: "application/pdf", body }));
  const viewer = await openCard(page, /Planta Eléctrica/);

  const host = viewer.locator(".plano-viewer-pages");
  const sheets = host.locator("[data-page]");
  await expect(sheets).toHaveCount(35, { timeout: 30_000 });
  const first = sheets.first().locator("canvas");
  await expect(first).toBeVisible({ timeout: 25_000 });
  expect(await host.locator("canvas").count()).toBeLessThan(8);

  const width = () => first.evaluate((el) => el.getBoundingClientRect().width);
  const fit = await width();
  await zoomToMax(page);
  await expect.poll(width).toBeGreaterThan(fit * 2.8);
  expect(await host.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(fit);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  const pixels = await first.evaluate((el) => (el as HTMLCanvasElement).width * (el as HTMLCanvasElement).height);
  expect(pixels).toBeLessThanOrEqual(8_388_608);

  await sheets.last().scrollIntoViewIfNeeded();
  await expect(sheets.last().locator("canvas")).toBeVisible({ timeout: 25_000 });
  // The pages scrolled past give their canvas back.
  await expect(sheets.first().locator("canvas")).toHaveCount(0);
});

test("R-14 image zoom scrolls inside the viewer", async ({ page }) => {
  await openPlanos(page);
  const viewer = await openCard(page, /Q5-detalle/);
  const img = viewer.locator("img.plano-viewer-image");
  await expect(img).toBeVisible();
  const host = viewer.locator(".plano-viewer-pages");
  // Measure the image itself: the viewer's own padding does not zoom.
  const width = () => img.evaluate((el) => el.getBoundingClientRect().width);
  const fit = await width();
  await zoomToMax(page);
  await expect.poll(width).toBeGreaterThan(fit * 2.8);
  expect(await host.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(fit);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("R-14 an image that cannot load says so", async ({ page, consoleGuard }) => {
  consoleGuard.allow(/status of 404/);
  await openPlanos(page);
  await page.route(/\/api\/media\//, (route) => route.fulfill({ status: 404, body: "" }));
  const viewer = await openCard(page, /Q5-detalle/);
  // The alert is an empty state: the message plus its retry and open-original actions.
  await expect(viewer.getByRole("alert")).toContainText(t.planos.viewerError);
});

test("R-14 an oversized set is bounded and says so", async ({ page }) => {
  test.setTimeout(120_000);
  const body = await manyPages(505);
  await openPlanos(page);
  await page.route(/\/api\/media\/.*\.pdf$/, (route) => route.fulfill({ contentType: "application/pdf", body }));
  const viewer = await openCard(page, /Planta Eléctrica/);
  await expect(viewer.locator("[data-page]")).toHaveCount(500, { timeout: 60_000 });
  await expect(viewer.getByRole("status")).toHaveText("Se muestran las primeras 500 de 505 páginas.");
});
