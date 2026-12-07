import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setTheme, type Theme } from "./helpers/prefs";
import { dictionaries } from "../src/i18n/dictionaries";

// Task 3: each look is scoped to its own wrapper. The auth screens carry the
// .raphel-auth look (rounded, unclipped buttons on the warm ground) and never
// the /app wrapper, while the /app wrapper carries its own tokens.

const themes: Theme[] = ["dark", "light"];
const submitName = new RegExp(`^(${dictionaries.es.login.submit}|${dictionaries.en.login.submit})`);

for (const theme of themes) {
  test(`/login carries the auth look, not the /app wrapper (${theme})`, async ({ page }) => {
    await setTheme(page, theme);
    await page.goto("/login");
    const submit = page.getByRole("button", { name: submitName });
    await expect(submit).toBeVisible();
    const look = await submit.evaluate((el) => {
      const s = getComputedStyle(el);
      return { radius: s.borderTopLeftRadius, clip: s.clipPath };
    });
    // raphel-auth.css: .btn { clip-path: none; border-radius: var(--radius-sm) = 8px }
    expect(look.radius).toBe("8px");
    expect(look.clip).toBe("none");
    expect(await page.locator(".raphel-auth").count()).toBe(1);
    expect(await page.locator(".raphel-app").count()).toBe(0);
    // body:has(.raphel-auth) paints the auth ground.
    const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bodyBg).toBe(theme === "dark" ? "rgb(20, 18, 16)" : "rgb(239, 236, 229)");
  });

  test(`/app wrapper carries the scoped tokens and the sheet root (${theme})`, async ({ page }) => {
    await setTheme(page, theme);
    await loginAs(page, "resident");
    await page.goto("/app");
    const wrapper = page.locator(".raphel-app");
    await expect(wrapper).toHaveCount(1);
    const tokens = await wrapper.evaluate((el) => {
      const s = getComputedStyle(el);
      return {
        radius: s.getPropertyValue("--radius").trim(),
        radiusSm: s.getPropertyValue("--radius-sm").trim(),
        paper: s.getPropertyValue("--paper").trim().toLowerCase(),
        backgroundSize: s.backgroundSize,
      };
    });
    expect(tokens.radius).toBe("10px");
    expect(tokens.radiusSm).toBe("6px");
    expect(tokens.paper).toBe(theme === "dark" ? "#141210" : "#efece5");
    expect(tokens.backgroundSize).toContain("16px 16px");
    await expect(page.locator(".raphel-app > #sheet-root:last-child")).toHaveCount(1);
    // body:has(.raphel-app) paints the ground behind the wrapper (iOS overscroll).
    const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bodyBg).toBe(theme === "dark" ? "rgb(20, 18, 16)" : "rgb(239, 236, 229)");
  });
}
