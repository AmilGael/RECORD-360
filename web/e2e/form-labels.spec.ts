import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme } from "./helpers/prefs";
import { assertNoHorizontalOverflow } from "./helpers/watch";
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

for (const lang of langs) {
  for (const theme of themes) {
    test(`R-29 the assignment form keeps each label with its control (${lang}, ${theme})`, async ({ page }, info) => {
      const phone = info.project.name === "phone";
      const width = phone ? 390 : 1440;
      await page.setViewportSize({ width, height: phone ? 844 : 900 });
      await setLang(page, lang);
      await setTheme(page, theme);
      await loginAs(page, "admin");
      const href = await page.getByRole("link", { name: "E2E Obra Demo" }).first().getAttribute("href");
      await page.goto(`${href}/equipo`);
      const t = dictionaries[lang].project;
      const form = page.locator(".assignment-form");
      await expect(form).toBeVisible();

      const box = async (locator: Locator) => (await locator.boundingBox())!;
      const role = form.getByLabel(dictionaries[lang].admin.selectRole);
      const user = form.getByLabel(t.chooseUser);
      const parts = {
        roleLabel: await box(form.locator("label").first()),
        role: await box(role),
        userLabel: await box(form.locator("label").nth(1)),
        user: await box(user),
        submit: await box(form.getByRole("button", { name: t.assign, exact: true })),
      };
      for (const [label, control] of [[parts.roleLabel, parts.role], [parts.userLabel, parts.user]]) {
        expect(control.y, "control sits under its label").toBeGreaterThanOrEqual(label.y + label.height - 1);
        expect(Math.abs(control.x - label.x), "label and control share a left edge").toBeLessThanOrEqual(2);
      }
      const bottom = (b: { y: number; height: number }) => b.y + b.height;
      if (phone) {
        expect(parts.userLabel.y).toBeGreaterThan(bottom(parts.role));
        expect(parts.submit.y).toBeGreaterThan(bottom(parts.user));
        expect(Math.abs(parts.role.width - parts.user.width)).toBeLessThanOrEqual(2);
      } else {
        expect(Math.abs(bottom(parts.role) - bottom(parts.user)), "one row").toBeLessThanOrEqual(4);
        expect(Math.abs(bottom(parts.submit) - bottom(parts.user)), "button on the row").toBeLessThanOrEqual(6);
      }
      await assertNoHorizontalOverflow(page, "equipo");
      await form.screenshot({ path: `e2e/artifacts/r-29/assignment-${lang}-${theme}-${width}.png`, animations: "disabled", caret: "initial" });
    });
  }
}
