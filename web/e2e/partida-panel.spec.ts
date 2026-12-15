import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme, type Theme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";
import { OBRA, createPartidaInWorkspace, expectWorkspaceReady, openPanelMenu, selectPartida, startsWith, type T } from "./helpers/partida";

// The partida preview opens in the side sheet (components/sheet.tsx): a
// right-hand panel from 640px up, the whole screen below. `?p=` names the open
// partida; the sheet owns one history entry, so Back closes it in place.

const langs: Lang[] = ["es", "en"];
const themes: Theme[] = ["dark", "light"];
const BLOQUE = "Cocina";
const PARTIDA_A = "Instalación eléctrica";
const PARTIDA_B = "Plomería y desagües";

async function prepare(page: Page, lang: Lang, theme: Theme = "dark") {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setLang(page, lang);
  await setTheme(page, theme);
}

async function openBloque(page: Page, t: T) {
  await page.goto("/app/obras");
  await page.waitForLoadState("networkidle");
  const obra = page.getByRole("link", { name: startsWith(OBRA) }).first();
  await expect(obra).toBeVisible();
  const obraHref = await obra.getAttribute("href");
  if (!obraHref) throw new Error("obra has no href");
  await page.goto(obraHref);
  await page.waitForLoadState("networkidle");
  const bloque = page.getByRole("link", { name: startsWith(BLOQUE) }).first();
  await expect(bloque).toBeVisible();
  const bloqueHref = await bloque.getAttribute("href");
  if (!bloqueHref) throw new Error("bloque has no href");
  await page.goto(bloqueHref);
  await page.waitForLoadState("networkidle");
  await expectWorkspaceReady(page, t);
}

const sheet = (page: Page, name: string) => page.getByRole("dialog", { name });

// The route skeleton (loading.tsx) must never replace the workspace. The sheet
// may show its own short skeleton while the preview's entries load.
async function watchSkel(page: Page) {
  await page.evaluate(() => {
    (window as unknown as { __skelSeen?: boolean }).__skelSeen = false;
    new MutationObserver(() => {
      if ([...document.querySelectorAll(".skel")].some((el) => !el.closest('[role="dialog"]'))) {
        (window as unknown as { __skelSeen?: boolean }).__skelSeen = true;
      }
    }).observe(document.documentElement, { childList: true, subtree: true });
  });
}

for (const lang of langs) {
  const t = dictionaries[lang];

  for (const theme of themes) {
    test(`a card opens the preview sheet titled with the partida (${lang}, ${theme})`, async ({ page }, info) => {
      await prepare(page, lang, theme);
      await loginAs(page, "admin");
      await openBloque(page, t);
      await watchSkel(page);
      const start = Date.now();
      await selectPartida(page, PARTIDA_A);
      expect(Date.now() - start, "sheet visible within 1s").toBeLessThan(1000);
      await expect(sheet(page, PARTIDA_A)).toBeVisible();
      await expect(sheet(page, PARTIDA_A).getByRole("link", { name: t.project.openCuaderno })).toBeVisible();
      expect(await page.evaluate(() => (window as unknown as { __skelSeen?: boolean }).__skelSeen)).toBeFalsy();
      await expect(page.locator(".skel")).toHaveCount(0);

      const box = await sheet(page, PARTIDA_A).boundingBox();
      const viewport = page.viewportSize();
      if (!box || !viewport) throw new Error("sheet or viewport has no size");
      if (info.project.name === "phone") {
        expect(Math.round(box.width), "full-screen on the phone").toBe(viewport.width);
        expect(Math.round(box.height)).toBe(viewport.height);
      } else {
        expect(box.width, "a side panel on desktop").toBeLessThan(viewport.width / 2);
        expect(Math.round(box.x + box.width)).toBe(viewport.width);
      }
      await page.screenshot({ path: `e2e/artifacts/partida-panel/open-${lang}-${theme}-${info.project.name}.png`, fullPage: true });
    });
  }

  test(`Escape closes the sheet and keeps the workspace (${lang})`, async ({ page }) => {
    await prepare(page, lang);
    await loginAs(page, "admin");
    await openBloque(page, t);
    const workspace = new URL(page.url());
    await selectPartida(page, PARTIDA_A);
    await page.keyboard.press("Escape");
    await expect(sheet(page, PARTIDA_A)).toHaveCount(0);
    const after = new URL(page.url());
    expect(after.pathname).toBe(workspace.pathname);
    expect(after.searchParams.get("block")).toBe(workspace.searchParams.get("block"));
    expect(after.searchParams.get("p")).toBeNull();
    // Focus goes back to the card that opened it.
    await expect(page.getByRole("button", { name: startsWith(PARTIDA_A) })).toBeFocused();
  });

  test(`Escape in Más acciones closes the menu only; the sheet stays and focus is on the trigger (${lang})`, async ({ page }) => {
    await prepare(page, lang);
    await loginAs(page, "admin");
    await openBloque(page, t);
    await selectPartida(page, PARTIDA_A);
    const open = sheet(page, PARTIDA_A);
    const trigger = open.getByRole("button", { name: t.project.moreActions, exact: true });
    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(open).toBeVisible();
    await expect(trigger).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(open).toHaveCount(0);
  });

  test(`Back closes the sheet in place, keeping the search (${lang})`, async ({ page }) => {
    await prepare(page, lang);
    await loginAs(page, "admin");
    await openBloque(page, t);
    await page.getByPlaceholder(t.project.searchPartidas).fill("Plom");
    await expect(page).toHaveURL(/[?&]q=Plom/);
    await selectPartida(page, PARTIDA_B);
    await page.goBack();
    await expect(sheet(page, PARTIDA_B)).toHaveCount(0);
    const after = new URL(page.url());
    expect(after.searchParams.get("block"), "still in the bloque workspace").toBeTruthy();
    expect(after.searchParams.get("q")).toBe("Plom");
    expect(after.searchParams.get("p")).toBeNull();
    await expect(page.getByRole("button", { name: startsWith(PARTIDA_B) })).toBeVisible();

    // Opening another partida after closing still takes one Back to close.
    await page.getByPlaceholder(t.project.searchPartidas).fill("");
    await selectPartida(page, PARTIDA_A);
    await page.goBack();
    await expect(sheet(page, PARTIDA_A)).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get("block")).toBeTruthy();
  });

  test(`Forward reopens the sheet; closing it again leaves no extra entry (${lang})`, async ({ page }) => {
    await prepare(page, lang);
    await loginAs(page, "admin");
    await openBloque(page, t);
    const workspace = new URL(page.url());
    await selectPartida(page, PARTIDA_A);
    await page.goBack();
    await expect(sheet(page, PARTIDA_A)).toHaveCount(0);

    await page.goForward();
    await expect(sheet(page, PARTIDA_A)).toBeVisible();
    expect(new URL(page.url()).searchParams.get("p")).toBeTruthy();

    // Escape pops the adopted entry: the workspace without `p`, not a duplicate
    // entry that would reopen the sheet.
    await page.keyboard.press("Escape");
    await expect(sheet(page, PARTIDA_A)).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (history.state as { sheet?: boolean } | null)?.sheet === true)).toBe(false);
    expect(new URL(page.url()).searchParams.has("p")).toBe(false);
    expect(new URL(page.url()).searchParams.get("block")).toBe(workspace.searchParams.get("block"));
    await page.goBack();
    await expect.poll(() => new URL(page.url()).searchParams.has("block"), "one Back leaves the workspace").toBe(false);
  });

  test(`a ?p= deep link opens the sheet on load (${lang})`, async ({ page }) => {
    await prepare(page, lang);
    await loginAs(page, "admin");
    await openBloque(page, t);
    await selectPartida(page, PARTIDA_A);
    const deep = page.url();
    await page.goto("/app");
    await page.goto(deep);
    await page.waitForLoadState("networkidle");
    await expect(sheet(page, PARTIDA_A)).toBeVisible();
    await page.goBack();
    await expect(sheet(page, PARTIDA_A)).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get("block"), "Back from a deep link stays in the workspace").toBeTruthy();
    expect(new URL(page.url()).searchParams.has("p"), "Back from a deep link clears p").toBe(false);
  });

  test(`a ?p= deep link stays closed after Escape, close button, or backdrop (${lang})`, async ({ page }, info) => {
    await prepare(page, lang);
    await loginAs(page, "admin");
    await openBloque(page, t);
    await selectPartida(page, PARTIDA_A);
    const deep = page.url();
    const blockId = new URL(deep).searchParams.get("block");

    await page.goto("/app");
    await page.goto(deep);
    await page.waitForLoadState("networkidle");
    await expect(sheet(page, PARTIDA_A)).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(sheet(page, PARTIDA_A)).toHaveCount(0);
    await page.waitForTimeout(1000);
    await expect(sheet(page, PARTIDA_A)).toHaveCount(0);
    expect(new URL(page.url()).searchParams.has("p"), "Escape clears p permanently").toBe(false);
    expect(new URL(page.url()).searchParams.get("block")).toBe(blockId);

    // Close button on a fresh deep link also stays closed.
    await page.goto(deep);
    await page.waitForLoadState("networkidle");
    await expect(sheet(page, PARTIDA_A)).toBeVisible();
    await sheet(page, PARTIDA_A).getByRole("button", { name: t.project.panelClose }).click();
    await expect(sheet(page, PARTIDA_A)).toHaveCount(0);
    await page.waitForTimeout(1000);
    await expect(sheet(page, PARTIDA_A)).toHaveCount(0);
    expect(new URL(page.url()).searchParams.has("p"), "close button clears p permanently").toBe(false);

    // Backdrop click on desktop (phone sheet is full-screen) also stays closed.
    if (info.project.name !== "phone") {
      await page.goto(deep);
      await page.waitForLoadState("networkidle");
      await expect(sheet(page, PARTIDA_A)).toBeVisible();
      await page.locator(".sheet-backdrop").click({ position: { x: 10, y: 10 } });
      await expect(sheet(page, PARTIDA_A)).toHaveCount(0);
      await page.waitForTimeout(1000);
      await expect(sheet(page, PARTIDA_A)).toHaveCount(0);
      expect(new URL(page.url()).searchParams.has("p"), "backdrop clears p permanently").toBe(false);
    }
  });

  test(`offline, the sheet shows the offline message (${lang})`, async ({ page, context, consoleGuard }) => {
    // The production build prefetches the sheet's links; offline, those fetches fail and log.
    consoleGuard.allow(/^console\.error: Failed to load resource: net::ERR_INTERNET_DISCONNECTED$/);
    consoleGuard.allow(/^console\.error: Failed to fetch RSC payload for [\s\S]*TypeError: Failed to fetch/);
    await prepare(page, lang);
    await loginAs(page, "admin");
    await openBloque(page, t);
    await context.setOffline(true);
    try {
      await page.getByRole("button", { name: startsWith(PARTIDA_A) }).first().click();
      await expect(sheet(page, PARTIDA_A)).toBeVisible();
      await expect(sheet(page, PARTIDA_A).getByRole("alert")).toContainText(t.project.panelOffline);
    } finally {
      await context.setOffline(false);
    }
  });

  test(`Nuevo registro focuses the composer (${lang})`, async ({ page }) => {
    await prepare(page, lang);
    await loginAs(page, "admin");
    await openBloque(page, t);
    await selectPartida(page, PARTIDA_A);
    const link = sheet(page, PARTIDA_A).getByRole("link", { name: t.project.newRegistro });
    await expect(link).toBeVisible();
    const href = await link.getAttribute("href");
    if (!href) throw new Error("Nuevo registro has no href");
    await page.goto(href);
    await page.waitForLoadState("networkidle");
    await expect(page.locator("#composer textarea")).toBeFocused();
  });

  test(`a concluded partida has no progress input (${lang})`, async ({ page }) => {
    await prepare(page, lang);
    await loginAs(page, "admin");
    await openBloque(page, t);
    const name = `Q4 concluida ${lang} ${Date.now()}`;
    await createPartidaInWorkspace(page, t, name);
    await selectPartida(page, name);
    const partidaId = new URL(page.url()).searchParams.get("p");
    const progressInput = page.locator(`#panel-progress-${partidaId}`);
    await openPanelMenu(sheet(page, name), t);
    await sheet(page, name).getByRole("button", { name: t.lifecycle.concludePartida }).click();
    await expect(page.getByText(`${t.lifecycle.concluded} · 100%`)).toBeVisible();
    await expect(progressInput).toHaveCount(0);
    // The menu closed on submit and gave focus back to its button.
    await expect(sheet(page, name).getByRole("button", { name: t.project.moreActions, exact: true })).toBeFocused();
    // A concluded partida shows Firmas with the way to sign, in plain view.
    await expect(sheet(page, name).getByRole("link", { name: t.signatures.sign, exact: true })).toBeVisible();
    await openPanelMenu(sheet(page, name), t);
    await sheet(page, name).getByRole("button", { name: t.lifecycle.reopenPartida }).click();
    await expect(progressInput).toBeVisible();
  });

  test(`reopening a concluded partida restores its real progress in the input (${lang})`, async ({ page }) => {
    await prepare(page, lang);
    await loginAs(page, "admin");
    await openBloque(page, t);
    const name = `Reabrir avance ${lang} ${Date.now()}`;
    await createPartidaInWorkspace(page, t, name);
    await selectPartida(page, name);
    const partidaId = new URL(page.url()).searchParams.get("p");
    const open = sheet(page, name);
    const progressInput = page.locator(`#panel-progress-${partidaId}`);

    await progressInput.fill("40");
    await open.getByRole("button", { name: t.project.save, exact: true }).first().click();
    await expect(page.getByRole("button", { name: startsWith(name) })).toContainText("40%");

    await openPanelMenu(open, t);
    await open.getByRole("button", { name: t.lifecycle.concludePartida }).click();
    await expect(page.getByText(`${t.lifecycle.concluded} · 100%`)).toBeVisible();

    await openPanelMenu(open, t);
    await open.getByRole("button", { name: t.lifecycle.reopenPartida }).click();
    await expect(progressInput).toBeVisible();
    await expect(progressInput).toHaveValue("40");

    // Saving immediately keeps the restored progress rather than overwriting with 99.
    await open.getByRole("button", { name: t.project.save, exact: true }).first().click();
    await expect(page.getByRole("button", { name: startsWith(name) })).toContainText("40%");
    await expect(progressInput).toHaveValue("40");
  });

  test(`concluding moves the row into the collapsed Concluidas group; closing the sheet keeps focus off the page (${lang})`, async ({ page }) => {
    await prepare(page, lang);
    await loginAs(page, "admin");
    await openBloque(page, t);
    const name = `Foco concluir ${lang} ${Date.now()}`;
    await createPartidaInWorkspace(page, t, name);
    await selectPartida(page, name);
    const open = sheet(page, name);
    await openPanelMenu(open, t);
    await open.getByRole("button", { name: t.lifecycle.concludePartida }).click();
    await expect(page.getByText(`${t.lifecycle.concluded} · 100%`)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(open).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName ?? "BODY")).not.toBe("BODY");
    const focus = await page.evaluate(() => ({
      summary: document.activeElement?.matches("details.partida-group > summary") ?? false,
      row: document.activeElement?.hasAttribute("data-partida-id") ?? false,
    }));
    expect(focus.summary || focus.row, "focus is on the Concluidas summary or the row").toBe(true);
  });

  test(`moving the open partida to another bloque closes its sheet and clears ?p= (${lang})`, async ({ page }) => {
    await prepare(page, lang);
    await loginAs(page, "admin");
    await openBloque(page, t);
    const name = `Movida ${lang} ${Date.now()}`;
    await createPartidaInWorkspace(page, t, name);
    await selectPartida(page, name);
    const open = sheet(page, name);
    await openPanelMenu(open, t);
    await open.getByText(t.project.editPartida).click();
    const moveForm = open.locator("form").filter({ has: page.getByLabel(t.project.moveTo) });
    // The select takes its bloque from the preview and remounts when it lands,
    // so a pick made before then is lost: wait for the current bloque first.
    await expect(moveForm.getByLabel(t.project.moveTo)).not.toHaveValue("");
    await moveForm.getByLabel(t.project.moveTo).selectOption({ label: "Sala" });
    await moveForm.getByRole("button").click();

    // It left this bloque's grid: the sheet closes with it and the address bar forgets it.
    await expect(open).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByRole("button", { name: startsWith(name) })).toHaveCount(0);
    await expect.poll(() => new URL(page.url()).searchParams.has("p")).toBe(false);
  });

  test(`progress save updates the sheet and the card (${lang})`, async ({ page }) => {
    await prepare(page, lang);
    await loginAs(page, "admin");
    await openBloque(page, t);
    const name = `Q4 avance ${lang} ${Date.now()}`;
    await createPartidaInWorkspace(page, t, name);
    await selectPartida(page, name);
    const partidaId = new URL(page.url()).searchParams.get("p");
    const input = page.locator(`#panel-progress-${partidaId}`);
    await input.fill("37");
    await sheet(page, name).getByRole("button", { name: t.project.save, exact: true }).first().click();
    await expect(page.getByRole("button", { name: startsWith(name) })).toContainText("37%");
    await expect(sheet(page, name)).toBeVisible();
    await expect(input).toHaveValue("37");
  });
}

for (const [lang, width] of [["es", 390], ["en", 390], ["es", 344]] as const) {
  test(`the Más acciones popover stays inside the viewport at ${width}px (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await prepare(page, lang);
    await loginAs(page, "admin");
    await openBloque(page, dictionaries[lang]);
    await selectPartida(page, PARTIDA_A);
    const open = sheet(page, PARTIDA_A);
    await open.getByRole("button", { name: dictionaries[lang].project.moreActions, exact: true }).click();
    const panel = open.locator(".overflow-panel");
    await expect(panel).toBeVisible();
    const box = (await panel.boundingBox())!;
    expect(box.x, "left edge inside").toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, "right edge inside").toBeLessThanOrEqual(width);
  });
}

test("desktop: the card grid keeps the full width; swapping partidas loads no document", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "layout check is desktop");
  await prepare(page, "es");
  await loginAs(page, "admin");
  await openBloque(page, dictionaries.es);
  const grid = page.locator(".partida-groups");
  const workspace = page.locator(".workspace");
  const gb = await grid.boundingBox();
  const wb = await workspace.boundingBox();
  expect(gb && wb, "grid and workspace visible").toBeTruthy();
  expect((gb?.width ?? 0) / (wb?.width ?? 1), "no column held back for a preview").toBeGreaterThan(0.9);

  const documents: string[] = [];
  page.on("request", (req) => {
    if (req.resourceType() === "document") documents.push(req.url());
  });
  await selectPartida(page, PARTIDA_A);
  await page.keyboard.press("Escape");
  await selectPartida(page, PARTIDA_B);
  await expect(sheet(page, PARTIDA_B)).toBeVisible();
  expect(documents, "no document request while swapping partidas").toEqual([]);
  await page.screenshot({ path: `e2e/artifacts/partida-panel/desktop-es-${info.project.name}.png`, fullPage: true });
});
