import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";

const langs: Lang[] = ["es", "en"];
const themes = ["dark", "light"] as const;

/** Controls a person can use. Hidden honeypots, file inputs, and picker stand-ins stay out. */
async function unlabeled(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const text = (label: HTMLLabelElement) => {
      const clone = label.cloneNode(true) as HTMLLabelElement;
      clone.querySelectorAll("input, textarea, select").forEach((node) => node.remove());
      return (clone.textContent ?? "").replace(/\s+/g, " ").trim();
    };
    const bad: string[] = [];
    for (const el of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input, textarea, select")) {
      if (el instanceof HTMLInputElement && (el.type === "hidden" || el.type === "file")) continue;
      if (el.closest("[hidden], [aria-hidden='true']")) continue;
      const labels: HTMLLabelElement[] = [];
      if (el.id) {
        document.querySelectorAll("label").forEach((label) => {
          if (label.htmlFor === el.id) labels.push(label);
        });
      }
      const wrap = el.closest("label");
      if (wrap) labels.push(wrap);
      const name = labels.map(text).join(" ").trim();
      if (!name) bad.push(`${el.tagName.toLowerCase()}[name=${el.getAttribute("name") ?? ""}]`);
    }
    return bad;
  });
}

for (const lang of langs) {
  for (const theme of themes) {
    test(`R-29 account screens label every field (${lang}, ${theme})`, async ({ page }, info) => {
      const phone = info.project.name === "phone";
      const width = phone ? 390 : 1440;
      await page.setViewportSize({ width, height: phone ? 844 : 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await setLang(page, lang);
      await setTheme(page, theme);
      const copy = dictionaries[lang];

      await page.goto("/login");
      await expect(page.getByRole("heading", { name: copy.login.title })).toBeVisible();
      expect(await unlabeled(page), "login").toEqual([]);
      await page.screenshot({ path: `e2e/artifacts/r-29/login-${lang}-${theme}-${width}.png`, fullPage: true, animations: "disabled", caret: "initial" });

      await page.goto("/request-access");
      await expect(page.getByRole("heading", { name: copy.requestAccess.title })).toBeVisible();
      await expect(page.getByLabel(copy.requestAccess.phone)).toHaveAttribute("placeholder", "809 000 0000");
      await expect(page.getByText(copy.requestAccess.website)).toBeVisible();
      await expect(page.getByText(copy.requestAccess.message)).toBeVisible();
      expect(await unlabeled(page), "request-access").toEqual([]);
      await page.screenshot({ path: `e2e/artifacts/r-29/access-${lang}-${theme}-${width}.png`, fullPage: true, animations: "disabled", caret: "initial" });

      await page.goto("/forgot-password");
      await expect(page.getByRole("heading", { name: copy.forgotPassword.title })).toBeVisible();
      expect(await unlabeled(page), "forgot").toEqual([]);

      await page.goto("/reset/not-a-token");
      await expect(page.getByRole("heading", { name: copy.resetPassword.title })).toBeVisible();
      expect(await unlabeled(page), "reset").toEqual([]);

      await page.goto("/activate/not-a-token");
      await expect(page.getByRole("heading", { name: copy.activateAccount.title })).toBeVisible();
      expect(await unlabeled(page), "activate").toEqual([]);
    });

    test(`R-29 app forms label every field (${lang}, ${theme})`, async ({ page }, info) => {
      const phone = info.project.name === "phone";
      const width = phone ? 390 : 1440;
      await page.setViewportSize({ width, height: phone ? 844 : 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await setLang(page, lang);
      await setTheme(page, theme);
      await loginAs(page, "admin");

      await page.goto("/app");
      expect(await unlabeled(page), "home").toEqual([]);
      await page.screenshot({ path: `e2e/artifacts/r-29/home-${lang}-${theme}-${width}.png`, fullPage: true, animations: "disabled", caret: "initial" });
      const demo = page.getByRole("link", { name: "E2E Obra Demo" });
      const projectHref = (await demo.count())
        ? await demo.getAttribute("href")
        : await page.locator('a[href^="/app/projects/"]').first().getAttribute("href");

      await page.goto("/app/pending");
      expect(await unlabeled(page), "pending").toEqual([]);
      await page.goto("/app/notifications");
      expect(await unlabeled(page), "notifications").toEqual([]);
      await page.goto("/app/admin");
      expect(await unlabeled(page), "admin").toEqual([]);

      if (projectHref) {
        await page.goto(projectHref);
        expect(await unlabeled(page), "project").toEqual([]);
        await page.screenshot({ path: `e2e/artifacts/r-29/project-${lang}-${theme}-${width}.png`, fullPage: true, animations: "disabled", caret: "initial" });
        const partida = page.locator('a[href^="/app/partidas/"]').first();
        if (await partida.count()) {
          await partida.click();
          await page.waitForURL(/\/app\/partidas\//);
          expect(await unlabeled(page), "partida").toEqual([]);
        }
      }
    });
  }
}
