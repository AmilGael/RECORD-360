import type { Page, Request } from "@playwright/test";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";
import { OBRA, follow, selectPartida, startsWith } from "./helpers/partida";

const langs: Lang[] = ["es", "en"];
const MATCH = "Gabinetes y encimera";
const OTHER = "Demolición de revestimientos";
const HIDDEN_PANEL = "Plomería y desagües";

test.use({ timezoneId: "America/Santo_Domingo" });

async function openObra(page: Page) {
  await page.goto("/app/obras");
  await follow(page, startsWith(OBRA));
}

async function openCocina(page: Page) {
  await follow(page, startsWith("Cocina"));
  await expect(page).toHaveURL(/[?&]block=/);
  await expect(page.getByRole("button", { name: startsWith(MATCH) })).toBeVisible();
}

function mark(page: Page) {
  return page.evaluate(() => { (window as Window & { __r360?: number }).__r360 = 1; });
}

function marker(page: Page) {
  return page.evaluate(() => (window as Window & { __r360?: number }).__r360);
}

for (const lang of langs) {
  const t = dictionaries[lang];

  test(`partida name filter (${lang})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await setLang(page, lang);
    await loginAs(page, "admin");
    await openObra(page);
    const obraPath = new URL(page.url()).pathname;
    await openCocina(page);
    await mark(page);

    let documents = 0;
    const onDocument = (req: Request) => {
      if (req.resourceType() === "document") documents += 1;
    };
    page.on("request", onDocument);

    const box = page.getByPlaceholder(t.project.searchPartidas);
    await box.pressSequentially("Gab", { delay: 20 });
    await expect(page.getByRole("button", { name: startsWith(MATCH) })).toBeVisible();
    await expect(page.getByRole("button", { name: startsWith(OTHER) })).toHaveCount(0);
    expect(documents, "typing does not load a document").toBe(0);
    expect(await marker(page)).toBe(1);

    await expect(page).toHaveURL(/[?&]q=Gab/);
    expect(documents, "replaceState does not load a document").toBe(0);
    expect(await marker(page)).toBe(1);
    page.off("request", onDocument);

    await box.fill("zzzzzz");
    await expect(page.getByText(t.project.noResults, { exact: true })).toBeVisible();
    // A search with no match says so; it is not the "no partidas yet" label.
    await expect(page.getByText(t.project.emptyBlockTitle, { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: startsWith(MATCH) })).toHaveCount(0);
    expect(await marker(page)).toBe(1);
    await expect(page).toHaveURL(/[?&]q=zzzzzz/);

    const filtered = page.url();
    await page.getByRole("button", { name: t.nav.backAria }).click();
    await page.waitForURL((url) => url.toString() !== filtered);
    const back = new URL(page.url());
    expect(back.pathname).toBe(obraPath);
    expect(back.searchParams.has("block"), "Volver leaves the list for the screen that opened it").toBe(false);
    expect(back.searchParams.has("q")).toBe(false);

    await openCocina(page);
    const deep = new URL(page.url());
    deep.searchParams.set("q", "Gab");
    const response = await page.goto(deep.toString());
    const html = await response?.text();
    if (!html) throw new Error("deep link returned no document");
    const rendered = html.replace(/<script[\s\S]*?<\/script>/gi, "");
    expect(rendered).toContain(MATCH);
    expect(rendered).not.toContain(OTHER);
    await expect(page.getByRole("button", { name: startsWith(MATCH) })).toBeVisible();
    await expect(page.getByRole("button", { name: startsWith(OTHER) })).toHaveCount(0);

    const plain = new URL(page.url());
    plain.searchParams.delete("q");
    await page.goto(plain.toString());
    await expect(page.getByRole("button", { name: startsWith(OTHER) })).toBeVisible();

    const form = page.locator("form.tree-filter");
    await form.locator(".ui-disclosure-trigger").click();
    await form.locator('input[name="pmin"]').fill("0");
    await form.locator('input[name="q"]').fill("Gab");
    expect(new URL(page.url()).searchParams.get("q"), "facet submit happens before replaceState").toBeNull();
    await form.locator('button[type="submit"]').click();
    await page.waitForLoadState("networkidle");
    const landed = new URL(page.url());
    expect(landed.searchParams.get("q")).toBe("Gab");
    expect(landed.searchParams.get("pmin")).toBe("0");
    await expect(page.getByRole("button", { name: startsWith(MATCH) })).toBeVisible();
    await expect(page.getByRole("button", { name: startsWith(OTHER) })).toHaveCount(0);

    await selectPartida(page, MATCH);
    await page.getByPlaceholder(t.project.searchPartidas).fill("Plom");
    await expect(page.getByRole("heading", { level: 2, name: MATCH })).toBeVisible();
    await expect(page.getByRole("button", { name: startsWith(MATCH) })).toHaveCount(0);
    await expect(page.getByRole("button", { name: startsWith(HIDDEN_PANEL) })).toBeVisible();
    expect(new URL(page.url()).searchParams.get("p")).toBeTruthy();
  });

  test(`pressing Enter in the name filter updates the URL on the client without reload or empty params (${lang})`, async ({ page, context }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await setLang(page, lang);
    await loginAs(page, "admin");
    await openObra(page);
    const obraPath = new URL(page.url()).pathname;
    await openCocina(page);
    await mark(page);

    let documents = 0;
    const onDocument = (req: Request) => {
      if (req.resourceType() === "document") documents += 1;
    };
    page.on("request", onDocument);

    const box = page.getByPlaceholder(t.project.searchPartidas);
    await box.fill("Gab");
    await box.press("Enter");
    await expect(page).toHaveURL(/[?&]q=Gab/);
    expect(documents, "Enter does not trigger a full document reload").toBe(0);
    expect(await marker(page), "page instance survives Enter").toBe(1);
    const afterEnter = new URL(page.url());
    expect(afterEnter.searchParams.has("pmin")).toBe(false);
    expect(afterEnter.searchParams.has("pmax")).toBe(false);
    expect(afterEnter.searchParams.has("ffrom")).toBe(false);
    expect(afterEnter.searchParams.has("fto")).toBe(false);

    // Offline, pressing Enter stays on the workspace instead of hitting the offline page.
    await context.setOffline(true);
    try {
      await box.fill("Plom");
      await box.press("Enter");
      await expect(page).toHaveURL(/[?&]q=Plom/);
      expect(await marker(page), "offline Enter stays in-app").toBe(1);
      await expect(page.getByRole("button", { name: startsWith(HIDDEN_PANEL) })).toBeVisible();
    } finally {
      await context.setOffline(false);
    }

    page.off("request", onDocument);

    // Volver still returns to the obra overview.
    const filtered = page.url();
    await page.getByRole("button", { name: t.nav.backAria }).click();
    await page.waitForURL((url) => url.toString() !== filtered);
    expect(new URL(page.url()).pathname).toBe(obraPath);
  });

  test(`switching bloque resets the name filter instead of showing no results (${lang})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await setLang(page, lang);
    await loginAs(page, "admin");
    await openObra(page);
    await openCocina(page);

    const box = page.getByPlaceholder(t.project.searchPartidas);
    await box.fill("Gab");
    await expect(page.getByRole("button", { name: startsWith(MATCH) })).toBeVisible();
    await expect(page.getByRole("button", { name: startsWith(OTHER) })).toHaveCount(0);

    await page.locator(".space-bloques").getByRole("link", { name: startsWith("Sala") }).click();
    await expect(page.locator(".partida-grid-head .bloque-label")).toHaveText("Sala");
    await expect(box).toHaveValue("");
    await expect(page.getByText(t.project.noResults, { exact: true })).toHaveCount(0);
    await expect(page.locator("button.partida-card-btn").first()).toBeVisible();
  });

  test(`Limpiar shows only when a filter is active and keeps the current bloque (${lang})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await setLang(page, lang);
    await loginAs(page, "admin");
    await openObra(page);
    await openCocina(page);
    const blockId = new URL(page.url()).searchParams.get("block");
    const clearLink = page.locator("form.tree-filter").getByRole("link", { name: t.project.clear, exact: true });

    await expect(clearLink).toHaveCount(0);

    const box = page.getByPlaceholder(t.project.searchPartidas);
    await box.fill("Gab");
    await expect(clearLink).toBeVisible();

    await clearLink.click();
    await expect(box).toHaveValue("");
    await expect(clearLink).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get("block")).toBe(blockId);
    expect(new URL(page.url()).searchParams.has("q")).toBe(false);
  });

  test(`bloque with no partidas shows its empty label (${lang})`, async ({ page }) => {
    await setLang(page, lang);
    await loginAs(page, "admin");
    await openObra(page);
    // A bloque id with no partidas renders the same empty workspace as a new
    // bloque, without writing one into the shared data.
    const url = new URL(page.url());
    url.searchParams.set("block", "e2e-bloque-sin-partidas");
    await page.goto(url.toString());
    await page.waitForLoadState("networkidle");
    await expect(page.getByText(t.project.emptyBlockTitle, { exact: true })).toBeVisible();
    await expect(page.getByText(t.project.noResults, { exact: true })).toHaveCount(0);
    await expect(page.locator("button.partida-card-btn")).toHaveCount(0);
  });
}

for (const lang of langs) {
  for (const theme of ["dark", "light"] as const) {
    test(`partida creation dates are localized and submit ISO bounds (${lang}, ${theme})`, async ({ page }, info) => {
      if (info.project.name === "desktop") await page.setViewportSize({ width: 1440, height: 900 });
      await setLang(page, lang);
      await setTheme(page, theme);
      await loginAs(page, "admin");
      await openObra(page);
      await openCocina(page);
      const form = page.locator("form.tree-filter");
      await form.locator(".ui-disclosure-trigger").click();
      const from = form.locator('input[name="ffrom"]:visible, [data-local-date="ffrom"]');
      const to = form.locator('input[name="fto"]:visible, [data-local-date="fto"]');
      if (lang === "es") {
        await expect(from).toHaveAttribute("placeholder", "dd/mm/aaaa", { timeout: 3000 });
        await expect(to).toHaveAttribute("placeholder", "dd/mm/aaaa", { timeout: 3000 });
        await from.fill("02/11/2026");
        await to.fill("18/12/2026");
      } else {
        await expect(from).toHaveAttribute("type", "date");
        await expect(to).toHaveAttribute("type", "date");
        await from.fill("2026-11-02");
        await to.fill("2026-12-18");
      }
      // The disclosure trigger shares the name; the submit button applies the filter.
      await form.locator('button[type="submit"]', { hasText: dictionaries[lang].project.filter }).click();
      await expect(page).toHaveURL((url) =>
        url.searchParams.get("ffrom") === "2026-11-02" && url.searchParams.get("fto") === "2026-12-18",
      );
      await page.waitForLoadState("networkidle");
      await expect(from).toHaveValue(lang === "es" ? "02/11/2026" : "2026-11-02");
      await expect(to).toHaveValue(lang === "es" ? "18/12/2026" : "2026-12-18");
      await page.screenshot({ caret: "initial", path: `e2e/artifacts/r-18/partida-filter-${lang}-${theme}-${info.project.name}.png` });
    });
  }
}
