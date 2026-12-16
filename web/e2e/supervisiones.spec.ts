import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/guards";
import { credentialsFor, loginAs, signOut } from "./helpers/auth";
import { setLang, setTheme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";
import { OBRA, startsWith } from "./helpers/partida";

// Local disk only. The phone PUTs one photo per request to the app upload URL.
// The R2 presigned URL is the same client with a different URL, and is a
// post-merge check on raphel360.com.

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function obraPath(page: Page): Promise<string> {
  await page.goto("/app/obras");
  await page.waitForLoadState("networkidle");
  const obra = page.getByRole("link", { name: startsWith(OBRA) }).first();
  await expect(obra).toBeVisible();
  const href = await obra.getAttribute("href");
  if (!href) throw new Error("obra has no href");
  return new URL(href, "http://localhost").pathname;
}

test("a supervisor records offline and a resident reads, replies, and downloads the PDF", async ({ page }, info) => {
  test.setTimeout(180_000);
  const dir = path.join("e2e/artifacts/q12");
  await mkdir(dir, { recursive: true });
  const wide = path.join(dir, "wide.jpg");
  const tall = path.join(dir, "tall.jpg");
  const firma = path.join(dir, "firma.png");
  await sharp({ create: { width: 4032, height: 3024, channels: 3, background: "#c4564a" } }).jpeg().toFile(wide);
  await sharp({ create: { width: 480, height: 640, channels: 3, background: "#3d6b58" } }).jpeg().toFile(tall);
  await writeFile(firma, PNG);

  const es = dictionaries.es;
  const S = es.supervision;
  const supervisorEmail = credentialsFor("supervisor").email;

  await setLang(page, "es");
  await setTheme(page, "dark");
  await loginAs(page, "admin");
  const base = await obraPath(page);
  await page.goto(`${base}/equipo`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { name: es.project.assignmentsTitle })).toBeVisible();
  const assigned = page.getByText(supervisorEmail, { exact: true });
  if ((await assigned.count()) === 0) {
    const userSelect = page.getByRole("combobox", { name: es.project.chooseUser });
    await userSelect.click();
    const option = page.getByRole("option", { name: new RegExp(supervisorEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) });
    await expect(option.first()).toBeVisible();
    await option.first().click();
    await page.getByRole("button", { name: es.project.assign, exact: true }).click();
    await expect(assigned).toBeVisible();
  }
  await signOut(page);

  await loginAs(page, "supervisor");
  await page.goto("/app/settings#firma");
  await page.waitForLoadState("networkidle");
  const firmaSection = page.locator("#firma");
  if (await firmaSection.getByText(es.settings.firmaMissing).count()) {
    await firmaSection.locator('input[name="signature"]').setInputFiles(firma);
    const saveFirma = firmaSection.getByRole("button", { name: es.settings.save });
    await expect(saveFirma).toBeEnabled();
    await saveFirma.click();
    await expect(firmaSection.getByText(es.settings.firmaOnFile)).toBeVisible();
  }

  await page.goto(`${base}/supervisiones/new`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByLabel(S.area)).toBeVisible();
  await page.context().setOffline(true);

  const pick = page.locator('input[type="file"][multiple]');
  await pick.setInputFiles([wide, tall]);
  await expect(page.locator(".supervision-thumb")).toHaveCount(2);
  await page.getByLabel(S.area).selectOption({ label: "Sala" });
  await page.getByRole("radio", { name: S.priorityCritical }).click();
  await page.getByLabel(S.description).fill("Fisura en el muro de la sala.");
  await page.getByRole("button", { name: S.addAnother }).click();
  await expect(page.locator(".supervision-thumb")).toHaveCount(0);

  await pick.setInputFiles(wide);
  await expect(page.locator(".supervision-thumb")).toHaveCount(1);
  await page.getByLabel(S.area).selectOption({ label: es.project.ungrouped });
  await page.getByRole("radio", { name: S.priorityLow }).click();
  await page.getByLabel(S.description).fill("Mancha en el piso, sin bloque.");
  await page.getByRole("button", { name: S.review }).click();
  await expect(page.getByRole("heading", { name: S.reviewTitle })).toBeVisible();
  await page.screenshot({
    animations: "disabled",
    path: `e2e/artifacts/q12/review-${info.project.name}.png`,
  });

  let syncs = 0;
  const uploads: { part: string; body: Buffer }[] = [];
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (req.method() === "POST" && url.pathname === "/api/supervisiones/sync") syncs += 1;
  });
  // A fetch() Blob body is not on the request event. The route sees the bytes
  // the phone actually sends, which are the bytes the server stores.
  await page.route("**/api/supervisiones/uploads/put?*", async (route) => {
    const req = route.request();
    const raw = req.postDataBuffer();
    if (raw) uploads.push({ part: new URL(req.url()).searchParams.get("part") ?? "", body: Buffer.from(raw) });
    await route.continue();
  });
  await page.getByRole("button", { name: S.save }).click();
  await expect(page.locator(".supervision-capture").getByRole("alert")).toContainText(S.pending);

  await page.context().setOffline(false);
  await expect.poll(() => syncs, { timeout: 30_000 }).toBe(1);

  const views: { bytes: number; width: number; height: number }[] = [];
  const pdfSizes: number[] = [];
  for (const item of uploads) {
    if (item.part === "view") {
      const meta = await sharp(item.body).metadata();
      views.push({ bytes: item.body.length, width: meta.width ?? 0, height: meta.height ?? 0 });
    } else if (item.part === "pdf") {
      pdfSizes.push(item.body.length);
    }
  }
  expect(views.length).toBeGreaterThan(0);
  for (const view of views) expect(Math.max(view.width, view.height)).toBeLessThanOrEqual(1600);
  for (const size of pdfSizes) expect(size).toBeLessThanOrEqual(16 * 1024);
  const view = views.reduce((best, item) =>
    Math.max(item.width, item.height) > Math.max(best.width, best.height) ? item : best,
  );
  const siblingBytes = Math.max(...pdfSizes);
  await writeFile(
    path.join(dir, `photo-sizes-${info.project.name}.json`),
    JSON.stringify({ view, siblingBytes, views, pdfSizes }, null, 2),
  );

  await page.goto(`${base}/supervisiones`);
  await page.waitForLoadState("networkidle");
  const created = page.getByRole("link", { name: /Supervisión realizada el/ }).first();
  await expect(created).toBeVisible();
  await signOut(page);

  await loginAs(page, "resident");
  const residentName = (await page.locator(".rail-user-name").textContent())?.trim() ?? "";
  expect(residentName.length).toBeGreaterThan(0);
  await page.goto(`${base}/supervisiones`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("link", { name: S.new })).toHaveCount(0);
  const unread = page.getByRole("link", { name: /Supervisión realizada el/ }).first();
  await expect(unread).toContainText(S.unread);
  await unread.click();
  await page.waitForLoadState("networkidle");

  const readBy = page.locator("section").filter({ has: page.getByRole("heading", { name: S.readBy }) });
  await expect(readBy).toContainText(residentName);
  await page.getByLabel(S.replies).fill("Queda revisado.");
  await page.getByRole("button", { name: S.replySend }).click();
  await expect(page.getByText("Queda revisado.")).toBeVisible();

  const pdfHref = await page.getByRole("link", { name: S.download }).getAttribute("href");
  expect(pdfHref).toBeTruthy();
  const pdf = await page.request.get(pdfHref!);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toContain("application/pdf");
  expect((await pdf.body()).byteLength).toBeGreaterThan(100);

  await page.goto(`${base}/supervisiones/new`);
  await expect(page).toHaveURL(new RegExp(`${base}/supervisiones$`));
  await expect(page.getByRole("link", { name: S.new })).toHaveCount(0);

  await page.screenshot({
    animations: "disabled",
    path: `e2e/artifacts/q12/resident-list-${info.project.name}.png`,
  });

  const detailHref = await page.getByRole("link", { name: /Supervisión realizada el/ }).first().getAttribute("href");
  for (const lang of ["en", "es"] as Lang[]) {
    for (const theme of ["light", "dark"] as const) {
      await setLang(page, lang);
      await setTheme(page, theme);
      await page.goto(detailHref!);
      await page.waitForLoadState("networkidle");
      const dict = dictionaries[lang].supervision;
      await expect(page.getByRole("heading", { name: dict.readBy })).toBeVisible();
      await expect(page.getByText("Queda revisado.")).toBeVisible();
      await expect(page.getByRole("link", { name: dict.new })).toHaveCount(0);
      await page.screenshot({
        animations: "disabled",
        path: `e2e/artifacts/q12/detail-${info.project.name}-${lang}-${theme}.png`,
      });
    }
  }
});
