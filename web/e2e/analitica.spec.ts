import { mkdir } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme, type Theme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";
import { OBRA, startsWith } from "./helpers/partida";

const langs: Lang[] = ["es", "en"];
const themes: Theme[] = ["dark", "light"];

test.use({ timezoneId: "America/Santo_Domingo" });

function firstCount(text: string): number {
  const m = text.match(/\d+/);
  expect(m, `summary has a number: ${text}`).not.toBeNull();
  return Number(m![0]);
}

async function openAnalitica(page: Page, t: (typeof dictionaries)["es"]) {
  await page.goto("/app/obras");
  await page.waitForLoadState("networkidle");
  const obra = page.getByRole("link", { name: startsWith(OBRA) }).first();
  await expect(obra).toBeVisible();
  const href = await obra.getAttribute("href");
  if (!href) throw new Error("obra has no href");
  await page.goto(`${href}/analitica`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByText(t.project.analiticaGeneral, { exact: true })).toBeVisible();
}

async function assertChartTablesMatchSummaries(page: Page, viewData: string) {
  const charts = page.locator("section.analitica-chart-card");
  const n = await charts.count();
  expect(n).toBeGreaterThan(0);
  let checked = 0;
  for (let i = 0; i < n; i++) {
    const chart = charts.nth(i);
    const summary = chart.locator(".analitica-chart-head > span");
    await expect(summary).toHaveCount(1);
    const text = ((await summary.textContent()) ?? "").trim();
    const expected = firstCount(text);
    // Only a chart with no rendered figure (e.g. empty 30-day author list) omits the data table.
    if (await chart.getByRole("img").count() === 0) {
      expect(expected, `empty chart summary "${text}"`).toBe(0);
      continue;
    }
    const disclosure = chart.getByText(viewData, { exact: true });
    await expect(disclosure, `data table disclosure for "${text}"`).toBeVisible();
    await disclosure.click();
    const cells = chart.locator("table tbody td.mono");
    await expect(cells.first()).toBeVisible();
    const values = await cells.allTextContents();
    const sum = values.map((v) => Number(v.trim())).reduce((a, b) => a + b, 0);
    expect(sum, `${viewData} of "${text}"`).toBe(expected);
    checked += 1;
  }
  expect(checked, "at least one chart data table was verified").toBeGreaterThan(0);
}

for (const lang of langs) {
  const t = dictionaries[lang];
  for (const theme of themes) {
    test(`Analítica charts, plates and no horizontal scroll (${lang}, ${theme})`, async ({ page }, info) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await setLang(page, lang);
      await setTheme(page, theme);
      await loginAs(page, "admin");
      await openAnalitica(page, t);

      await expect(page.getByRole("heading", { name: t.project.analitica.weeklyTitle })).toBeVisible();
      await expect(page.getByText(t.project.analiticaByBloque, { exact: true })).toBeVisible();
      await assertChartTablesMatchSummaries(page, t.ui.viewDataTable);

      if (info.project.name === "phone") {
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, "no horizontal scroll at 390").toBeLessThanOrEqual(0);
      }

      await mkdir("e2e/artifacts/analitica", { recursive: true });
      await page.screenshot({
        path: `e2e/artifacts/analitica/${lang}-${theme}-${info.project.name}.png`,
        fullPage: true,
      });
    });
  }
}
