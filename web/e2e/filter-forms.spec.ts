import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme } from "./helpers/prefs";
import { assertNoHorizontalOverflow } from "./helpers/watch";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";

// R-29: the labeled filters must still stack full width in the phone sheet
// and sit on one baseline row on a desktop.
const pages = [
  { path: "/app/notifications", title: (lang: Lang) => dictionaries[lang].notifications.filters.sheetTitle },
  { path: "/app/pending", title: (lang: Lang) => dictionaries[lang].pendingWork.sheetTitle },
];

for (const lang of ["es", "en"] as const) {
  for (const theme of ["dark", "light"] as const) {
    test(`R-29 filter forms keep their layout (${lang}, ${theme})`, async ({ page }, info) => {
      const phone = info.project.name === "phone";
      const width = phone ? 390 : 1440;
      await page.setViewportSize({ width, height: phone ? 844 : 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await setLang(page, lang);
      await setTheme(page, theme);
      await loginAs(page, "admin");

      for (const { path, title } of pages) {
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        const form = page.locator(".filters-sheet-body > form");
        if (phone) {
          // A tap that lands before hydration is lost, so tap until it opens.
          const toggle = page.getByRole("button", { name: title(lang), exact: true });
          await expect(async () => {
            if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
            await expect(form).toBeVisible({ timeout: 2000 });
          }).toPass({ timeout: 30_000 });
        }
        await expect(form).toBeVisible();

        const layout = await form.evaluate((el) => {
          const outer = el.getBoundingClientRect();
          return [...el.children]
            .filter((child) => !(child instanceof HTMLInputElement && child.type === "hidden"))
            .map((child) => {
              const box = child.getBoundingClientRect();
              const control = child.querySelector("select, input:not([type='hidden']):not([aria-hidden='true'])");
              const field = control?.closest(".date-field") ?? control;
              return {
                name: child.textContent?.trim().slice(0, 30),
                left: Math.round(box.left - outer.left),
                short: Math.round(outer.width - box.width),
                height: Math.round(box.height),
                bottom: Math.round(box.bottom),
                controlShort: field ? Math.round(box.width - field.getBoundingClientRect().width) : 0,
              };
            });
        });

        for (const item of layout) {
          expect(item.height, `${path} ${item.name} is taller than a label and a control`).toBeLessThanOrEqual(96);
          if (phone) {
            expect(Math.abs(item.left), `${path} ${item.name} left edge`).toBeLessThanOrEqual(1);
            expect(Math.abs(item.short), `${path} ${item.name} width`).toBeLessThanOrEqual(1);
            expect(Math.abs(item.controlShort), `${path} ${item.name} control width`).toBeLessThanOrEqual(2);
          }
        }
        if (!phone) {
          await expect(form).toHaveCSS("flex-direction", "row");
          await expect(form).toHaveCSS("align-items", /end$/);
        }
        await assertNoHorizontalOverflow(page, path);
        await page.screenshot({
          animations: "disabled",
          caret: "initial",
          path: `e2e/artifacts/r-29/filters-${path.split("/").pop()}-${lang}-${theme}-${width}.png`,
        });
      }
    });
  }
}
