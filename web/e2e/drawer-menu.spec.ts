import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";

// R-20: the phone menu control is a real button. A tap on its label opens the
// drawer. Desktop keeps the sidebar in the page, so the control stays hidden.

const langs: Lang[] = ["es", "en"];

for (const lang of langs) {
  const t = dictionaries[lang];
  for (const theme of ["dark", "light"] as const) {
    test(`R-20 the menu button opens on a tap of its label (${lang}, ${theme})`, async ({ page }, info) => {
      const phone = info.project.name === "phone";
      const width = phone ? 390 : 1440;
      await page.setViewportSize({ width, height: phone ? 844 : 900 });
      await setLang(page, lang);
      await setTheme(page, theme);
      await loginAs(page, "admin");
      await page.goto("/app");
      await page.waitForLoadState("networkidle");

      const toggle = page.locator("button.drawer-toggle");
      const sites = page.getByRole("link", { name: t.nav.sites, exact: true });

      if (!phone) {
        await expect(toggle).toBeHidden();
        await expect(sites).toBeInViewport();
        await page.screenshot({ animations: "disabled", path: `e2e/artifacts/r-20/menu-${lang}-${theme}-${width}.png` });
        return;
      }

      await expect(toggle).toBeVisible();
      await expect(toggle).toHaveAccessibleName(t.sidebar.openMenu);
      expect(await toggle.evaluate((el) => el.tagName)).toBe("BUTTON");
      const box = await toggle.boundingBox();
      expect(box!.width, "tap width").toBeGreaterThanOrEqual(44);
      expect(box!.height, "tap height").toBeGreaterThanOrEqual(44);
      const select = await toggle.evaluate((el) => getComputedStyle(el).userSelect);
      expect(select, "the label must not steal the tap").toBe("none");

      await page.screenshot({ animations: "disabled", path: `e2e/artifacts/r-20/menu-${lang}-${theme}-${width}.png` });
      await toggle.locator(".drawer-toggle-label").tap();
      const selected = await page.evaluate(() => window.getSelection()?.toString() ?? "");
      expect(selected, "a tap selects no text").toBe("");
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(page.locator("#app-drawer")).toHaveClass(/is-open/);
      // The panel slides in over 200ms. Wait until the link is actually on screen.
      await expect(sites).toBeInViewport();
      await page.screenshot({ animations: "disabled", path: `e2e/artifacts/r-20/open-${lang}-${theme}-${width}.png` });

      // The open drawer is modal and covers the toggle: its own button closes it.
      await page.locator("#app-drawer").getByRole("button", { name: t.sheet.close, exact: true }).tap();
      await expect(toggle).toHaveAccessibleName(t.sidebar.openMenu);
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(page.locator("#app-drawer")).not.toHaveClass(/is-open/);
    });
  }
}
