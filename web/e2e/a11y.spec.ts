import { mkdir, writeFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme, type Theme } from "./helpers/prefs";
import { dictionaries } from "../src/i18n/dictionaries";
import { BLOQUE, OBRA, PARTIDA, fillReminder, follow, openCuaderno, sdLocalInput, selectPartida, startsWith } from "./helpers/partida";
import { textContrast } from "./helpers/contrast";
import { assertNoHorizontalOverflow, assertServerClean, collectServerErrors } from "./helpers/watch";
import { pickRadio } from "./helpers/radio";

// Smoke only. Serious and critical fail the run. Moderate issues are listed
// and left for a later pass — disabling a rule to go green is not a fix.

const t = dictionaries.es;
const themes: Theme[] = ["dark", "light"];

type Violation = Awaited<ReturnType<AxeBuilder["analyze"]>>["violations"][number];

function line(where: string, v: Violation): string {
  const targets = v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" || ");
  return `${where} | ${v.impact} | ${v.id} | ${targets}`;
}

async function scan(page: Page, where: string): Promise<{ blocking: string[]; moderate: string[] }> {
  const results = await new AxeBuilder({ page }).analyze();
  const blocking = results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => line(where, v));
  const moderate = results.violations
    .filter((v) => v.impact === "moderate")
    .map((v) => line(where, v));
  return { blocking, moderate };
}

/** A fresh database has no change request, and the detail screen is one of the screens to scan. */
async function createRequest(page: Page) {
  await page.getByRole("button", { name: t.changes.new }).click();
  const sheet = page.getByRole("dialog", { name: t.changes.new });
  await pickRadio(sheet, t.requests.kindChange);
  await pickRadio(sheet, t.requests.severityImportant);
  await sheet.getByPlaceholder(t.changes.fieldTitle).fill(`Solicitud para axe ${Date.now()}`);
  await sheet.getByRole("combobox", { name: t.changes.fieldPartidas }).click();
  await sheet.getByRole("option", { name: BLOQUE }).click();
  await sheet.getByRole("combobox", { name: t.changes.fieldPartidas }).click();
  await fillReminder(sheet, sdLocalInput(2));
  await expect(sheet.getByText(t.gps.ready)).toBeVisible();
  await sheet.getByRole("button", { name: t.changes.new }).click();
  await expect(sheet).toHaveCount(0);
}

for (const theme of themes) {
  test(`axe on the demo screens (${theme})`, async ({ page }, info) => {
    test.setTimeout(180_000);
    const serverErrors = collectServerErrors(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await setLang(page, "es");
    await setTheme(page, theme);
    await page.context().grantPermissions(["geolocation"]);
    await page.context().setGeolocation({ latitude: 18.4861, longitude: -69.9312 });
    await loginAs(page, "admin");

    const blocking: string[] = [];
    const moderate: string[] = [];
    async function check(where: string) {
      await assertNoHorizontalOverflow(page, where);
      const found = await scan(page, `${info.project.name} ${theme} ${where}`);
      blocking.push(...found.blocking);
      moderate.push(...found.moderate);
    }

    await expect(page.getByRole("heading", { level: 1, name: t.activity.title })).toBeVisible();
    await check("Actividad");

    await page.goto("/app/obras");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { level: 1, name: t.dash.title })).toBeVisible();
    await check("Obras");

    await follow(page, startsWith(OBRA));
    await follow(page, startsWith(BLOQUE));
    await selectPartida(page, PARTIDA);
    await expect(page.getByRole("heading", { level: 2, name: PARTIDA })).toBeVisible();
    await check("bloque with panel");

    const projectPath = new URL(page.url()).pathname;
    await page.goto(`${projectPath}/planos`);
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("searchbox", { name: t.planos.search })).toBeVisible();
    await check("Planos");

    await page.goto("/app/notifications");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { level: 1, name: t.notifications.title })).toBeVisible();
    await check("Notificaciones");

    await page.goto(`${projectPath}/analitica`);
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: t.project.analitica.weeklyTitle })).toBeVisible();
    await check("Analítica");

    const projectId = projectPath.split("/")[3];
    const obra = `/app/projects/${projectId}`;
    async function visit(url: string, where: string, ready: () => Promise<void>) {
      await page.goto(url);
      await page.waitForLoadState("networkidle");
      await ready();
      await check(where);
    }
    const heading = (name: string | RegExp) => () => expect(page.getByRole("heading", { name }).first()).toBeVisible();

    await visit(`${obra}/solicitudes`, "Solicitudes", () => expect(page.getByRole("button", { name: t.changes.new })).toBeVisible());
    // An open request shows the integrate and reject controls. Create one on a fresh database.
    const openRows = page.locator(".cr-row").filter({ has: page.locator(".pdot.open") });
    await page.waitForLoadState("networkidle");
    if ((await openRows.count()) === 0) {
      await createRequest(page);
      await expect(openRows.first()).toBeVisible();
    }
    const requestHref = await openRows.first().locator("a.cr-title").getAttribute("href");
    if (!requestHref) throw new Error("no open change request to scan");
    await visit(requestHref, "change request", () => expect(page.getByRole("button", { name: t.changes.integrate })).toBeVisible());
    const merged = await textContrast(page.getByRole("button", { name: t.changes.integrate }));
    if (merged.ratio < 4.5) blocking.push(`${info.project.name} ${theme} change request | integrate button ${merged.ratio.toFixed(2)}:1 (${merged.detail})`);

    await visit(`${obra}/informes`, "Informes", () => expect(page.getByText(t.informes.title, { exact: true })).toBeVisible());
    await visit(`${obra}/equipo`, "Equipo de obra", heading(t.project.siteDetails));

    await page.goto(`${obra}`);
    await page.waitForLoadState("networkidle");
    await follow(page, startsWith(BLOQUE));
    await selectPartida(page, PARTIDA);
    await openCuaderno(page, t, PARTIDA);
    await check("partida");

    await visit("/app/pending", "Pendientes", heading(t.pendingWork.title));
    await visit("/app/admin", "Equipo", heading(t.admin.title));

    const body = moderate.length ? moderate.join("\n") : "(none)";
    await mkdir("e2e/artifacts/a11y", { recursive: true });
    await writeFile(`e2e/artifacts/a11y/moderate-${theme}-${info.project.name}.txt`, `${body}\n`);
    for (const item of moderate) info.annotations.push({ type: "moderate", description: item });
    expect(blocking, "serious or critical axe violations").toEqual([]);
    assertServerClean(serverErrors);
  });
}
