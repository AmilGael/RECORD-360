import { mkdir } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { BLOQUE, OBRA, fillAndSubmit, follow, openTestPartida, sealedCard, startsWith, sealedCards } from "./helpers/partida";
import { setLang, setTheme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";

const langs: Lang[] = ["es", "en"];
const themes = ["dark", "light"] as const;

async function overflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

async function fontPx(page: Page, selector: string): Promise<number> {
  return page.locator(selector).first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
}

/** Every piece of text on screen that renders under 12px, as "size: text". */
async function smallText(page: Page, scope: string): Promise<string[]> {
  return page.locator(scope).first().evaluate((root) => {
    const found: string[] = [];
    for (const el of [root, ...root.querySelectorAll("*")]) {
      const own = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent ?? "").join("").trim();
      if (!own || el.closest(".sr-only, option") || !el.checkVisibility({ checkVisibilityCSS: true })) continue;
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (size < 11.99) found.push(`${size}px: ${own.slice(0, 40)}`);
    }
    return found;
  });
}

for (const lang of langs) {
  for (const theme of themes) {
    test(`R-30 entry cards and the block page keep 12px text (${lang}, ${theme})`, async ({ page }, info) => {
      test.setTimeout(120_000);
      const phone = info.project.name === "phone";
      const width = phone ? 390 : 1440;
      await page.setViewportSize({ width, height: phone ? 844 : 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await setLang(page, lang);
      await setTheme(page, theme);
      await loginAs(page, "admin");
      const t = dictionaries[lang];

      await page.goto("/app/obras");
      await follow(page, startsWith(OBRA));
      await follow(page, startsWith(BLOQUE));
      await expect(page.locator(".space-head")).toBeVisible();
      expect(await smallText(page, ".space-panel"), "block page").toEqual([]);
      if (phone) expect(await overflow(page), "block").toBeLessThanOrEqual(1);

      await openTestPartida(page, t);
      const cards = sealedCards(page);
      if ((await cards.count()) === 0) {
        const text = `R-30 type floor ${Date.now()}`;
        await fillAndSubmit(page, t, text);
        await expect(sealedCard(page, text)).toBeVisible({ timeout: 30_000 });
      }
      await expect(cards.first()).toBeVisible();
      expect(await smallText(page, "main"), "entry cards").toEqual([]);
      if (phone) expect(await overflow(page), "entry cards").toBeLessThanOrEqual(1);
      await cards.first().screenshot({ path: `e2e/artifacts/r-30/card-${lang}-${theme}-${width}.png`, animations: "disabled", caret: "initial" });
    });

    test(`R-30 type stays at least 12px and the page does not overflow (${lang}, ${theme})`, async ({ page }, info) => {
      const phone = info.project.name === "phone";
      const width = phone ? 390 : 1440;
      await page.setViewportSize({ width, height: phone ? 844 : 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await setLang(page, lang);
      await setTheme(page, theme);
      await mkdir("e2e/artifacts/r-30", { recursive: true });
      const shot = {
        animations: "disabled" as const,
        caret: "initial" as const,
        fullPage: true,
      };

      await page.goto("/");
      expect(await fontPx(page, ".kicker")).toBeGreaterThanOrEqual(12);
      expect(await fontPx(page, ".lp-plate dt")).toBeGreaterThanOrEqual(12);
      expect(await fontPx(page, ".lp-plate-step")).toBeGreaterThanOrEqual(12);
      expect(await fontPx(page, ".lp-seal-mark")).toBeGreaterThanOrEqual(12);
      if (phone) expect(await overflow(page), "landing").toBeLessThanOrEqual(1);
      if (phone) await page.screenshot({ ...shot, path: `e2e/artifacts/r-30/landing-${lang}-${theme}-390.png` });

      await page.goto("/login");
      expect(await fontPx(page, ".login-foot")).toBeGreaterThanOrEqual(12);
      expect(await fontPx(page, ".brand .tag")).toBeGreaterThanOrEqual(12);
      const links = page.locator(".login-foot a");
      await expect(links).toHaveCount(2);
      const tops = await links.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().top));
      expect(tops[1], "footer links share a line").toBeGreaterThan(tops[0] + 4);
      const linkWidths = await links.evaluateAll((nodes) =>
        nodes.map((node) => node.scrollWidth - node.clientWidth),
      );
      expect(Math.max(...linkWidths), "a footer link overflows itself").toBeLessThanOrEqual(1);
      if (phone) expect(await overflow(page), "login").toBeLessThanOrEqual(1);
      if (phone) await page.screenshot({ ...shot, path: `e2e/artifacts/r-30/login-${lang}-${theme}-390.png` });

      for (const path of ["/request-access", "/forgot-password"]) {
        await page.goto(path);
        expect(await fontPx(page, ".form-label")).toBeGreaterThanOrEqual(12);
        if (phone) expect(await overflow(page), path).toBeLessThanOrEqual(1);
        if (phone && path === "/request-access" && lang === "es" && theme === "dark") {
          await page.screenshot({ ...shot, path: "e2e/artifacts/r-30/access-es-dark-390.png" });
        }
      }

      await loginAs(page, "admin");
      expect(await smallText(page, "main"), "activity home").toEqual([]);
      if (phone) expect(await overflow(page), "home").toBeLessThanOrEqual(1);
      if (phone && theme === "dark") {
        await page.screenshot({ ...shot, path: `e2e/artifacts/r-30/home-${lang}-dark-390.png` });
      }

      await page.goto("/app/obras");
      expect(await fontPx(page, ".kicker")).toBeGreaterThanOrEqual(12);
      if (phone) expect(await overflow(page), "obras").toBeLessThanOrEqual(1);

      // Page content only: the sidebar also lists recent obras.
      const demo = page.getByRole("main").getByRole("link", { name: "E2E Obra Demo" });
      await demo.click();
      await page.waitForURL(/\/app\/projects\//);
      if (phone) expect(await overflow(page), "project").toBeLessThanOrEqual(1);
      if (phone && lang === "es" && theme === "dark") {
        await page.screenshot({ ...shot, path: "e2e/artifacts/r-30/project-es-dark-390.png" });
      }

      await page.goto("/app/admin");
      expect(await fontPx(page, ".form-label")).toBeGreaterThanOrEqual(12);
      if (phone) expect(await overflow(page), "admin").toBeLessThanOrEqual(1);
    });
  }
}
