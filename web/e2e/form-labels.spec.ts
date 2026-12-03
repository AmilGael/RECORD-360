import type { Locator, Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { test, expect } from "./helpers/guards";
import { credentialsFor, loginAs } from "./helpers/auth";
import { setLang, setTheme } from "./helpers/prefs";
import { assertNoHorizontalOverflow } from "./helpers/watch";
import { BLOQUE, OBRA, follow, openTestPartida, startsWith } from "./helpers/partida";
import { assertLocalDatabase } from "./setup/carga-load";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";

const langs: Lang[] = ["es", "en"];
const themes = ["dark", "light"] as const;

const prisma = new PrismaClient();
test.afterAll(() => prisma.$disconnect());

/**
 * Controls without a label a person can read. Hidden honeypots, file inputs,
 * and picker stand-ins stay out. A label that is not rendered does not count
 * for a control that is, except on the selection checkboxes in a list, which
 * only need a name for assistive technology.
 */
async function unlabeled(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const shown = (el: Element) => el.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true });
    const text = (label: HTMLLabelElement, onlyShown: boolean) => {
      const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
      const parts: string[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement!;
        if (parent.closest("select, textarea, option, [aria-hidden='true']")) continue;
        if (onlyShown && (!shown(parent) || parent.closest(".sr-only"))) continue;
        parts.push(node.textContent ?? "");
      }
      return parts.join(" ").replace(/\s+/g, " ").trim();
    };
    const bad: string[] = [];
    for (const el of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input, textarea, select")) {
      if (el instanceof HTMLInputElement && (el.type === "hidden" || el.type === "file")) continue;
      if (el.closest("[hidden], [aria-hidden='true']")) continue;
      const onlyShown = shown(el) && !el.closest(".notif-select");
      const name = [...(el.labels ?? [])].map((label) => text(label, onlyShown)).join(" ").trim();
      if (!name) bad.push(`${el.tagName.toLowerCase()}[name=${el.getAttribute("name") ?? ""}]`);
    }
    return bad;
  });
}

/** Opens every disclosure, so folded fields are checked as a person sees them. */
async function unfold(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.querySelectorAll("details").forEach((node) => { node.open = true; });
    document.querySelectorAll(".filters-sheet-body").forEach((node) => node.classList.add("is-open"));
  });
}

test("R-29 the label check does not accept a label nobody can see", async ({ page }) => {
  await page.setContent(`
    <label style="display:none" for="a">Hidden</label><input id="a" name="hidden-label">
    <label><span style="visibility:hidden">Invisible</span><input name="invisible-text"></label>
    <label><input type="checkbox" name="empty-label"></label>
    <label for="b">Shown</label><input id="b" name="shown">
  `);
  expect(await unlabeled(page)).toEqual(["input[name=hidden-label]", "input[name=invisible-text]", "input[name=empty-label]"]);
});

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

      const check = async (where: string) => {
        await page.waitForLoadState("networkidle");
        await unfold(page);
        expect(await unlabeled(page), where).toEqual([]);
      };
      const shot = (name: string) => page.screenshot({
        path: `e2e/artifacts/r-29/${name}-${lang}-${theme}-${width}.png`, fullPage: true, animations: "disabled", caret: "initial",
      });

      await page.goto("/app");
      await check("home");
      await shot("home");

      await page.goto("/app/pending");
      await check("pending");
      await page.goto("/app/admin");
      await check("admin");

      // The demo fixture is required: a missing obra must fail, not skip.
      await page.goto("/app");
      await follow(page, startsWith(OBRA));
      await check("project");
      await shot("project");
      await follow(page, startsWith(BLOQUE));
      await expect(page.locator(".partida-filter-bar")).toBeVisible();
      await check("block");
      await shot("block");

      await openTestPartida(page, dictionaries[lang]);
      await expect(page).toHaveURL(/\/app\/partidas\//);
      await expect(page.locator("#composer")).toBeVisible();
      await check("partida");
      await shot("partida");
    });

    test(`R-29 a notification row checkbox has a name (${lang}, ${theme})`, async ({ page, baseURL }, info) => {
      expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
      assertLocalDatabase();
      const phone = info.project.name === "phone";
      await page.setViewportSize({ width: phone ? 390 : 1440, height: phone ? 844 : 900 });
      await setLang(page, lang);
      await setTheme(page, theme);
      await loginAs(page, "admin");

      // An empty inbox has no checkbox to check, so seed one row.
      const admin = await prisma.user.findUniqueOrThrow({ where: { email: credentialsFor("admin").email } });
      const title = `Aviso etiqueta ${lang} ${theme} ${info.project.name} ${Date.now()}`;
      const row = await prisma.notification.create({
        data: { companyId: admin.companyId, userId: admin.id, type: "request.created", eventKey: "request.created", title },
      });
      try {
        await page.goto("/app/notifications");
        await page.waitForLoadState("networkidle");
        const name = dictionaries[lang].notifications.select.replace("{title}", title);
        const box = page.getByRole("checkbox", { name, exact: true });
        await expect(box).toBeVisible();
        const labelText = await box.evaluate((el) => (el as HTMLInputElement).labels?.[0]?.textContent?.trim() ?? "");
        expect(labelText, "the wrapping label names the row").toBe(name);
        await unfold(page);
        expect(await unlabeled(page), "notifications").toEqual([]);
        await assertNoHorizontalOverflow(page, "notifications");
        await page.locator(".notif-row").filter({ hasText: title }).screenshot({ path: `e2e/artifacts/r-29/notification-row-${lang}-${theme}-${phone ? 390 : 1440}.png`, animations: "disabled", caret: "initial" });
      } finally {
        await prisma.notification.delete({ where: { id: row.id } });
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
