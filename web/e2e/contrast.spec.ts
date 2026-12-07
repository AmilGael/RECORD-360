import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/guards";
import { paint, textContrast } from "./helpers/contrast";
import { setTheme } from "./helpers/prefs";

for (const theme of ["light", "dark"] as const) {
  for (const width of [390, 1440]) {
    test(`R-24 sealed card labels clear 4.5:1 (${theme}, ${width})`, async ({ page }, info) => {
      test.skip(info.project.name === "phone" && width === 1440, "desktop width runs on the desktop project");
      test.skip(info.project.name === "desktop" && width === 390, "phone width runs on the phone project");
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await setTheme(page, theme);
      await page.goto("/");
      const dt = page.locator(".lp-plate--sealed dt").first();
      await expect(dt).toBeVisible();
      const label = await textContrast(dt);
      expect(label.ratio, label.detail).toBeGreaterThanOrEqual(4.5);
      const results = await new AxeBuilder({ page }).analyze();
      const contrastHits = results.violations.filter((v) => v.id === "color-contrast");
      expect(contrastHits, "landing color-contrast").toEqual([]);
      await page.screenshot({ animations: "disabled", caret: "initial", path: `e2e/artifacts/r-24/landing-${theme}-${width}.png` });
    });
  }
}

test("R-24 the colour sampler refuses a colour it cannot parse", async ({ page }) => {
  await page.goto("/login");
  await expect(paint(page, ["#ffffff", "not-a-colour"])).rejects.toThrow("unparseable colour");
});

// The auth screens paint their error alert inline, which axe cannot always
// resolve through color-mix(), so the alert is measured directly.
type Screen = { name: string; open: (page: Page) => Promise<void> };

/** Submits a form with values the server rejects, skipping the browser's own checks. */
async function submitRejected(page: Page, path: string, values: Record<string, string>) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
  await page.locator("form").evaluate((form) => form.setAttribute("novalidate", ""));
  for (const [name, value] of Object.entries(values)) await page.locator(`[name="${name}"]`).fill(value);
  await page.locator('button[type="submit"]').click();
}

const mismatch = { password: "una-clave-larga-1", confirm: "una-clave-larga-2" };
const screens: Screen[] = [
  { name: "login", open: async (page) => { await page.goto("/login?error=1"); } },
  { name: "request-access", open: (page) => submitRejected(page, "/request-access", { business: " ", name: " ", phone: " " }) },
  { name: "forgot-password", open: (page) => submitRejected(page, "/forgot-password", { email: "" }) },
  { name: "reset", open: (page) => submitRejected(page, "/reset/no-such-token", mismatch) },
  { name: "activate", open: (page) => submitRejected(page, "/activate/no-such-token", mismatch) },
];

for (const theme of ["light", "dark"] as const) {
  test(`R-24 auth error alerts clear 4.5:1 (${theme})`, async ({ page }, info) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await setTheme(page, theme);
    const failures: string[] = [];
    for (const screen of screens) {
      await screen.open(page);
      const alert = page.locator('form [role="alert"]');
      await expect(alert, screen.name).toBeVisible();
      // Measure the screen at rest: the pointer is still on the button it clicked,
      // and the button fades back from its pending and hover states.
      await page.mouse.move(0, 0);
      await expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && a instanceof CSSTransition).length), screen.name).toBe(0);
      const found = await textContrast(alert);
      if (found.ratio < 4.5) failures.push(`${screen.name} ${found.ratio.toFixed(2)}:1 (${found.detail})`);
      const axe = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
      for (const v of axe.violations) failures.push(`${screen.name} axe ${v.nodes.map((n) => n.target.join(" ")).join(" || ")}`);
      await page.screenshot({ animations: "disabled", caret: "initial", path: `e2e/artifacts/r-24/${screen.name}-${theme}-${info.project.name}.png` });
    }
    expect(failures).toEqual([]);
  });
}
