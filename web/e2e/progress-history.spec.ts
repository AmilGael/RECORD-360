import { mkdir } from "node:fs/promises";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme, type Theme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";
import {
  BLOQUE,
  OBRA,
  PARTIDA,
  expectWorkspaceReady,
  follow,
  openCuaderno,
  selectPartida,
  startsWith,
} from "./helpers/partida";
import { progressEntryText } from "../src/lib/progress/text";

const langs: Lang[] = ["es", "en"];
const themes: Theme[] = ["dark", "light"];

test.use({ timezoneId: "America/Santo_Domingo" });
test.describe.configure({ mode: "serial" });

function sentence(lang: Lang, from: number, to: number): string {
  return dictionaries[lang].record.progressEntry.replace("{from}", String(from)).replace("{to}", String(to));
}

test("sealed progress shows in the feed, the panel and Analítica", async ({ page }, info) => {
  test.setTimeout(180_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setLang(page, "es");
  await setTheme(page, "dark");
  await loginAs(page, "admin");

  const t = dictionaries.es;
  await page.goto("/app/obras");
  await follow(page, startsWith(OBRA));
  await follow(page, startsWith(BLOQUE));
  await expectWorkspaceReady(page, t);
  await selectPartida(page, PARTIDA);
  const workspaceUrl = page.url();
  await openCuaderno(page, t, PARTIDA);

  const form = page.locator("form.progress-edit");
  const input = form.locator('input[name="progressPct"]');
  await expect(input).toBeVisible();
  const current = Number(await input.inputValue());
  const first = current >= 99 ? 1 : current + 1;
  const second = first >= 99 ? 1 : first + 1;

  async function save(value: number, from: number) {
    await input.fill(String(value));
    await form.getByRole("button", { name: t.project.save }).click();
    await expect(page.locator(".record-note", { hasText: sentence("es", from, value) })).toBeVisible();
  }
  await save(first, current);
  await save(second, first);
  console.log(`q7b left ${PARTIDA} at ${second}% (${current} → ${first} → ${second})`);
  test.info().annotations.push({
    type: "progress-left",
    description: `${PARTIDA} ${current}% → ${first}% → ${second}% on ${info.project.name}`,
  });

  for (const lang of langs) {
    const copy = dictionaries[lang];
    for (const theme of themes) {
      await setLang(page, lang);
      await setTheme(page, theme);
      await page.reload();
      await page.waitForLoadState("networkidle");
      await expect(page.locator(".record-note", { hasText: sentence(lang, current, first) })).toBeVisible();
      await expect(page.locator(".record-note", { hasText: sentence(lang, first, second) })).toBeVisible();
      if (lang === "en") {
        await expect(page.getByText(progressEntryText(current, first), { exact: true })).toHaveCount(0);
        await expect(page.getByText(progressEntryText(first, second), { exact: true })).toHaveCount(0);
      }

      const chart = page.locator(".progress-chart").first();
      await expect(chart.getByRole("heading", { name: copy.project.analitica.progressTitle })).toBeVisible();
      await expect(chart.locator("svg")).toBeVisible();
      await expect(chart.locator(".progress-chart-summary")).toHaveText(/pts\/(?:día|day|semana|week)/);
      await chart.locator("summary").click();
      await expect(chart.locator("table")).toBeVisible();

      if (info.project.name === "phone") {
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, "no horizontal scroll at 390").toBeLessThanOrEqual(0);
      }

      await mkdir("e2e/artifacts/q7b", { recursive: true });
      await page.screenshot({
        path: `e2e/artifacts/q7b/${info.project.name}-${lang}-${theme}.png`,
        fullPage: true,
      });
    }
  }

  await setLang(page, "es");
  await setTheme(page, "dark");
  await page.goto(workspaceUrl);
  await page.waitForLoadState("networkidle");
  const panel = page.getByRole("dialog");
  await expect(panel.locator(".record-note, .panel-entry").filter({ hasText: sentence("es", first, second) }).first()).toBeVisible();
  const panelChart = panel.locator(".progress-chart");
  await expect(panelChart.locator("svg")).toBeVisible();
  await expect(panelChart.locator(".progress-chart-summary")).toHaveText(/pts\/(?:día|semana)/);

  const projectId = new URL(workspaceUrl).pathname.split("/")[3];
  await page.goto(`/app/projects/${projectId}/analitica`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { name: t.project.analitica.paceSection })).toBeVisible();
  const bloque = page.locator("article.analitica-bloque-card").filter({ hasText: BLOQUE }).first();
  const bloqueChart = bloque.locator(".progress-chart");
  await expect(bloqueChart.locator("svg")).toBeVisible();
  await bloqueChart.locator("summary").click();
  await expect(bloqueChart.locator("table")).toBeVisible();
  await expect(page.locator(".progress-pace").getByRole("link", { name: PARTIDA })).toBeVisible();
  await page.screenshot({
    path: `e2e/artifacts/q7b/${info.project.name}-analitica.png`,
    fullPage: true,
  });
});
