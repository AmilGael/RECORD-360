import type { Locator, Page } from "@playwright/test";
import { expect } from "./guards";
import type { dictionaries } from "../../src/i18n/dictionaries";

// Every registro written by e2e goes to ONE partida ("Pruebas automáticas" in
// bloque Sala of the demo obra) so the demo partidas stay clean.
export const OBRA = "E2E Obra Demo";
// An obra the fixture leaves with nobody assigned, so its Equipo tab always
// shows the assign form (the demo obra has the only resident, which hides it).
export const EQUIPO_OBRA = "E2E Obra Equipo";
export const BLOQUE = "Sala";
export const PARTIDA = "Pruebas automáticas";

export type T = (typeof dictionaries)["es"];

export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const startsWith = (s: string) => new RegExp(`^${escapeRe(s)}`);

/** Follows a link by its href: a click racing hydration can be swallowed. */
export async function follow(page: Page, name: RegExp): Promise<void> {
  const link = page.getByRole("link", { name }).first();
  await expect(link).toBeVisible();
  const href = await link.getAttribute("href");
  if (!href) throw new Error(`link ${name} has no href`);
  await page.goto(href);
  await page.waitForLoadState("networkidle");
}

/** Clicks a partida row (button, not a link) and waits for its panel heading. */
export async function selectPartida(page: Page, name: string): Promise<void> {
  const row = page.getByRole("button", { name: startsWith(name) }).first();
  await revealConcluded(page, row);
  await expect(row).toBeVisible();
  await row.click();
  await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
  await expect(page).toHaveURL(/[?&]p=/);
}

/** Opens the collapsed Concluidas group when `row` sits inside it. */
export async function revealConcluded(page: Page, row: Locator): Promise<void> {
  await row.waitFor({ state: "attached" });
  if (await row.isVisible()) return;
  const group = page.locator("details.partida-group:not([open]) > summary");
  if (await group.count()) await group.first().click();
}

/** Opens the panel's "Más acciones" menu (the project header has a button of the same name, so scope to the sheet). */
export async function openPanelMenu(sheet: Locator, t: T): Promise<void> {
  const trigger = sheet.getByRole("button", { name: t.project.moreActions, exact: true });
  if ((await trigger.getAttribute("aria-expanded")) !== "true") await trigger.click();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
}

/** Opens the selected partida's Cuaderno via the panel link (goto: Link clicks can hang on the ping bug). */
export async function openCuaderno(page: Page, t: T, name: string): Promise<void> {
  const link = page.getByRole("link", { name: t.project.openCuaderno }).first();
  await expect(link).toBeVisible();
  const href = await link.getAttribute("href");
  if (!href) throw new Error("Abrir cuaderno has no href");
  await page.goto(href);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

/** The bloque workspace has loaded: its "Nueva partida" button is shown (admins, open bloque). */
export async function expectWorkspaceReady(page: Page, t: T): Promise<void> {
  await expect(page.getByRole("button", { name: t.project.newPartidaButton, exact: true })).toBeVisible();
}

/** Creates a partida through the "Nueva partida" side sheet; resolves once the server answered and the sheet closed. */
export async function submitNewPartida(page: Page, t: T, name: string): Promise<void> {
  await page.getByRole("button", { name: t.project.newPartidaButton, exact: true }).click();
  const sheet = page.getByRole("dialog", { name: t.project.newPartidaButton });
  await expect(sheet).toBeVisible();
  await sheet.getByPlaceholder(t.project.newPartida).fill(name);
  const answered = page.waitForResponse((r) => r.request().method() === "POST" && Boolean(r.request().headers()["next-action"]));
  await sheet.getByRole("button", { name: t.project.add, exact: true }).click();
  expect((await answered).status()).toBe(200);
  await expect(sheet).toHaveCount(0);
}

/** Creates a partida in the current bloque workspace and reloads so the new card is on the grid. */
export async function createPartidaInWorkspace(page: Page, t: T, name: string): Promise<void> {
  await submitNewPartida(page, t, name);
  const card = page.getByRole("button", { name: startsWith(name) }).first();
  // The create action revalidates this route. A reload that starts while that
  // refresh is still replacing the document is aborted. Wait for the card, and
  // reload again if that navigation was cancelled.
  await expect(async () => {
    if (!(await card.isVisible())) await page.reload();
    await expect(card).toBeVisible();
  }).toPass();
}

/** Opens the e2e partida's Cuaderno, creating the partida in bloque Sala on first use. */
export async function openTestPartida(page: Page, t: T): Promise<void> {
  await page.goto("/app/obras");
  await follow(page, startsWith(OBRA));
  await follow(page, startsWith(BLOQUE));
  await expectWorkspaceReady(page, t);
  const partidaRow = page.getByRole("button", { name: startsWith(PARTIDA) });
  if ((await partidaRow.count()) === 0) {
    await submitNewPartida(page, t, PARTIDA);
    await expect(partidaRow.first()).toBeVisible();
  }
  await selectPartida(page, PARTIDA);
  await openCuaderno(page, t, PARTIDA);
}

/**
 * Fills a reminder. Spanish renders a text field (`data-local-datetime`) and
 * keeps the machine value in a hidden input, so the named control is not visible.
 * English keeps a visible `datetime-local`.
 */
export async function fillReminder(scope: Page | Locator, value: string): Promise<void> {
  const local = scope.locator("[data-local-datetime]:visible");
  if (await local.count()) {
    await local.first().fill(value);
    return;
  }
  await scope.locator('input[name="reminderDueAt"]:visible').first().fill(value);
}

/** Fills and submits the composer; the caller asserts the outcome. */
export async function fillAndSubmit(page: Page, t: T, text: string, reminder?: string): Promise<void> {
  await page.locator(`textarea[placeholder="${t.composer.placeholder}"]:visible`).first().fill(text);
  if (reminder) await fillReminder(page, reminder);
  await submitComposerWithoutLocation(page, t);
}

/** Submits in the default headless context, which has no geolocation permission. */
export async function submitComposerWithoutLocation(page: Page, t: T): Promise<void> {
  const composer = page.locator("#composer");
  await composer.getByRole("button", { name: startsWith(t.composer.submit) }).click();
  await composer.getByRole("button", { name: t.gps.saveWithout, exact: true }).click();
}

/** Record cards the server has sealed (only server-accepted registros carry a seal). */
export function sealedCards(page: Page) {
  return page.locator(".record-card").filter({ has: page.locator(".record-seal") });
}

/** The sealed record card for `text`. */
export function sealedCard(page: Page, text: string) {
  return sealedCards(page).filter({ hasText: text });
}

/**
 * Clicks a pending row's Resolve and waits for the server action to answer.
 * The row hides optimistically on click, so a reload before the answer would
 * race the action itself.
 */
export async function resolvePendingRow(page: Page, t: T, row: Locator): Promise<void> {
  const resolve = row.getByRole("button", { name: t.pendingWork.resolve, exact: true });
  await expect(resolve).toBeEnabled();
  const answered = page.waitForResponse((r) => r.request().method() === "POST" && Boolean(r.request().headers()["next-action"]));
  await resolve.click();
  await expect(row).toHaveCount(0);
  expect((await answered).status()).toBe(200);
}

/** A datetime-local value `hours` from now in Santo Domingo wall time. */
export function sdLocalInput(hours: number): string {
  const p: Record<string, string> = {};
  for (const { type, value } of new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Santo_Domingo", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(Date.now() + hours * 3_600_000))) p[type] = value;
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
