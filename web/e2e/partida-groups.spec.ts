import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";
import { ensureCocinaFixture } from "./helpers/cocina-fixture";
import { OBRA, follow, startsWith } from "./helpers/partida";

test.beforeAll(ensureCocinaFixture);

// The bloque lists its partidas by status: En curso, No iniciadas, then a
// collapsed Concluidas. A search opens Concluidas so its matches never hide.

for (const lang of ["es", "en"] as Lang[]) {
  test(`partidas are grouped by status; Concluidas starts collapsed and a search opens it (${lang})`, async ({ page }) => {
    const t = dictionaries[lang];
    await setLang(page, lang);
    await loginAs(page, "admin");
    await page.goto("/app/obras");
    await follow(page, startsWith(OBRA));
    await follow(page, startsWith("Cocina"));

    const titles = page.locator(".partida-group-title");
    const texts = (await titles.allTextContents()).map((x) => x.replace(/\s*\(\d+\)$/, ""));
    const order = [t.project.analitica.inProgress, t.project.groupNotStarted, t.project.groupConcluded];
    const seen = texts.map((x) => order.indexOf(x));
    expect(seen.every((i) => i >= 0), `known groups: ${texts.join(", ")}`).toBe(true);
    expect([...seen].sort((a, b) => a - b), "En curso, No iniciadas, Concluidas").toEqual(seen);
    for (const title of await titles.all()) await expect(title).toHaveText(/\(\d+\)$/);

    const concluded = page.locator("details.partida-group");
    await expect(concluded).toHaveCount(1);
    await expect(concluded).not.toHaveAttribute("open", "");
    await expect(concluded.locator("button.partida-card-btn").first()).toBeHidden();

    // No "0 registros" line anywhere.
    await expect(page.locator(".partida-card-meta").filter({ hasText: /^0 / })).toHaveCount(0);

    // Keyboard: the summary opens with Enter.
    await concluded.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(concluded).toHaveAttribute("open", "");
    await page.keyboard.press("Enter");
    await expect(concluded).not.toHaveAttribute("open", "");

    // Open, search, clear: the search holds it open and clearing returns the user's own choice (open).
    await concluded.locator("summary").click();
    await expect(concluded).toHaveAttribute("open", "");
    await page.getByPlaceholder(t.project.searchPartidas).fill("a");
    await page.getByPlaceholder(t.project.searchPartidas).fill("");
    await expect(concluded).toHaveAttribute("open", "");
    await concluded.locator("summary").click();
    await expect(concluded).not.toHaveAttribute("open", "");

    // A search opens it, even right after a close.
    await page.getByPlaceholder(t.project.searchPartidas).fill("a");
    await expect(concluded).toHaveAttribute("open", "");
    expect(await concluded.locator("summary").evaluate((el) => getComputedStyle(el).display)).toBe("list-item");
    // Clicking while the search holds it open changes nothing, and clearing returns the user's choice (closed).
    await concluded.locator("summary").click();
    await expect(concluded).toHaveAttribute("open", "");
    await page.getByPlaceholder(t.project.searchPartidas).fill("");
    await expect(concluded).not.toHaveAttribute("open", "");
  });
}
