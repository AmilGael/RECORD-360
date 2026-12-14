import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { test, expect } from "../helpers/guards";
import { credentialsFor, loginAs } from "../helpers/auth";
import { setLang } from "../helpers/prefs";
import { writeTinyPdf } from "../helpers/pdf";
import { BLOQUE as TEST_BLOQUE, EQUIPO_OBRA, PARTIDA as TEST_PARTIDA } from "../helpers/partida";
import { dictionaries } from "../../src/i18n/dictionaries";
import { expectWorkspaceReady, submitNewPartida } from "../helpers/partida";

// Permanent local demo data for later quests. Run with:
//   E2E_SETUP=1 npx playwright test --grep @setup --project desktop
// Each step checks before it writes, so a rerun only completes what an
// interrupted run left missing and writes nothing once the fixture is whole.
const OBRA = "E2E Obra Demo";
const BLOQUES: Record<string, string[]> = {
  "Cocina": ["Demolición de revestimientos", "Instalación eléctrica", "Plomería y desagües", "Gabinetes y encimera"],
  "Lavandería": ["Impermeabilización de piso", "Circuito eléctrico dedicado", "Tomas de agua y desagüe", "Cerámica de pared"],
  "Sala": ["Resanado de muros", "Cielo raso de yeso", "Piso porcelanato", "Pintura general"],
};
// Specs assume these exist from their first run, so a fresh database (CI) must
// have them before any spec starts: the e2e partida that every e2e registro
// goes to, and one plano (Planos hides its search box while it has no documents).
const SEED_PARTIDAS: Record<string, string[]> = { [TEST_BLOQUE]: [TEST_PARTIDA] };
const PLANO = "Planta Eléctrica";
// plano-viewer-render opens an image plano; it runs before planos-thumbs uploads one.
const IMAGE_PLANO = "Q5-detalle";
const PNG_1x1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const t = dictionaries.es;
const startsWith = (s: string) => new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);

test("creates the E2E Obra Demo fixture @setup", async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const baseURL = testInfo.project.use.baseURL ?? "";
  const host = new URL(baseURL).hostname;
  if (host !== "localhost" && host !== "127.0.0.1") {
    throw new Error(`Refusing to write fixture data to ${baseURL}: E2E_BASE_URL must be localhost.`);
  }
  const residentEmail = credentialsFor("resident").email;
  const created: string[] = [];

  await setLang(page, "es");
  await loginAs(page, "admin");
  await page.goto("/app/obras");
  await expect(page.getByRole("heading", { level: 1, name: t.dash.title })).toBeVisible();

  // Scoped to the page content: the sidebar also lists recent obras.
  const obraLink = page.getByRole("main").getByRole("link", { name: startsWith(OBRA) });
  if ((await obraLink.count()) === 0) {
    const nameInput = page.getByLabel(`${t.dash.newSite} *`);
    if (!(await nameInput.isVisible())) await page.getByRole("button", { name: t.dash.panelTitle, exact: true }).first().click();
    await nameInput.fill(OBRA);
    await page.getByRole("button", { name: startsWith(t.dash.create) }).click();
    created.push(`obra ${OBRA}`);
  }
  await obraLink.click();
  await page.waitForURL(/\/app\/projects\/[^/?]+$/);
  const projectUrl = new URL(page.url()).pathname;
  // Client navigation updates the URL while loading.tsx is still showing, so
  // existence checks must wait for the rendered page, not the skeleton.
  const newBloque = page.getByRole("button", { name: t.project.newBloque, exact: true });
  await expect(newBloque).toBeVisible();

  for (const bloque of Object.keys(BLOQUES)) {
    const bloqueLink = page.getByRole("link", { name: startsWith(bloque) });
    if ((await bloqueLink.count()) > 0) continue;
    // The create forms open in the side sheet behind their button.
    await newBloque.click();
    const sheet = page.getByRole("dialog", { name: t.project.newBloque });
    await sheet.getByPlaceholder(t.project.newSegment).fill(bloque);
    await sheet.getByRole("button", { name: t.project.add, exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await expect(bloqueLink).toBeVisible();
    created.push(`bloque ${bloque}`);
  }

  const partidasByBloque = Object.entries(BLOQUES).map(
    ([bloque, partidas]) => [bloque, [...partidas, ...(SEED_PARTIDAS[bloque] ?? [])]] as const,
  );
  for (const [bloque, partidas] of partidasByBloque) {
    await page.goto(projectUrl);
    await page.getByRole("link", { name: startsWith(bloque) }).click();
    await page.waitForURL(/[?&]block=/);
    await expectWorkspaceReady(page, t);
    for (const partida of partidas) {
      const partidaRow = page.getByRole("button", { name: startsWith(partida) });
      if ((await partidaRow.count()) > 0) continue;
      await submitNewPartida(page, t, partida);
      await expect(partidaRow).toBeVisible();
      created.push(`partida ${bloque} / ${partida}`);
    }
  }

  await page.goto(`${projectUrl}/equipo`);
  // The assign form hides once nobody is left to assign, so wait for the panel.
  await expect(page.getByRole("heading", { name: t.project.assignmentsTitle })).toBeVisible();
  const assigned = page.getByText(residentEmail, { exact: true });
  if ((await assigned.count()) === 0) {
    // One "choose a member" combobox; the assignment takes the member's own role.
    const userSelect = page.getByRole("combobox", { name: t.project.chooseUser });
    await userSelect.click();
    const residentOption = page.getByRole("option", { name: new RegExp(residentEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) });
    if ((await residentOption.count()) === 0) throw new Error("The resident account is not offered for assignment on this obra.");
    await residentOption.first().click();
    await page.getByRole("button", { name: t.project.assign, exact: true }).click();
    await expect(assigned).toBeVisible();
    created.push("resident assignment");
  }

  await page.goto(`${projectUrl}/planos`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("button", { name: t.planos.uploadByKind.PLANO })).toBeVisible();
  const planoCard = page.getByRole("button", { name: new RegExp(PLANO) });
  if ((await planoCard.count()) === 0) {
    const pdfPath = path.join("e2e", "artifacts", "setup", `${PLANO}.pdf`);
    await writeTinyPdf(pdfPath);
    await page.getByRole("button", { name: t.planos.uploadByKind.PLANO }).click();
    const pdfSheet = page.getByRole("dialog", { name: t.planos.uploadByKind.PLANO });
    await pdfSheet.locator('input[type="file"][name="file"]').setInputFiles(pdfPath);
    await pdfSheet.getByRole("button", { name: t.planos.uploadByKind.PLANO }).click();
    await expect(planoCard.first()).toBeVisible({ timeout: 60_000 });
    created.push(`plano ${PLANO}`);
  }
  const imageCard = page.getByRole("button", { name: new RegExp(IMAGE_PLANO) });
  if ((await imageCard.count()) === 0) {
    const pngPath = path.join("e2e", "artifacts", "setup", `${IMAGE_PLANO}.png`);
    await mkdir(path.dirname(pngPath), { recursive: true });
    await writeFile(pngPath, PNG_1x1);
    await page.getByRole("button", { name: t.planos.uploadByKind.PLANO }).click();
    const pngSheet = page.getByRole("dialog", { name: t.planos.uploadByKind.PLANO });
    await pngSheet.locator('input[type="file"][name="file"]').setInputFiles(pngPath);
    await pngSheet.getByRole("button", { name: t.planos.uploadByKind.PLANO }).click();
    await expect(imageCard.first()).toBeVisible({ timeout: 60_000 });
    created.push(`plano ${IMAGE_PLANO}`);
  }

  await page.goto("/app/obras");
  await expect(page.getByRole("heading", { level: 1, name: t.dash.title })).toBeVisible();
  const equipoLink = page.getByRole("main").getByRole("link", { name: startsWith(EQUIPO_OBRA) });
  if ((await equipoLink.count()) === 0) {
    await page.getByRole("button", { name: t.dash.panelTitle, exact: true }).first().click();
    const sheet = page.getByRole("dialog", { name: t.dash.panelTitle });
    await sheet.getByLabel(`${t.dash.newSite} *`).fill(EQUIPO_OBRA);
    await sheet.getByRole("button", { name: startsWith(t.dash.create) }).click();
    await expect(equipoLink).toBeVisible();
    created.push(`obra ${EQUIPO_OBRA}`);
  }

  testInfo.annotations.push({
    type: "fixture",
    description: created.length ? `created: ${created.join(", ")}` : `${OBRA} already complete; nothing written.`,
  });
});
