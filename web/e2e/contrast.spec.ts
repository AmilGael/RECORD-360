import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./helpers/guards";

function channel(value: number) {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function contrast(fg: [number, number, number], bg: [number, number, number]) {
  const lum = ([r, g, b]: [number, number, number]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  const a = lum(fg);
  const b = lum(bg);
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

for (const theme of ["light", "dark"] as const) {
  for (const width of [390, 1440]) {
    test(`R-24 sealed card labels clear 4.5:1 (${theme}, ${width})`, async ({ page }, info) => {
      test.skip(info.project.name === "phone" && width === 1440, "desktop width runs on the desktop project");
      test.skip(info.project.name === "desktop" && width === 390, "phone width runs on the phone project");
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.context().addCookies([{ name: "r360_theme", value: theme, url: "http://localhost:3100" }]);
      await page.goto("/");
      const dt = page.locator(".lp-plate--sealed dt").first();
      await expect(dt).toBeVisible();
      const colors = await dt.evaluate((el) => {
        const plate = el.closest(".lp-plate") as HTMLElement;
        const sample = (css: string) => {
          const canvas = document.createElement("canvas");
          const ctx = canvas.getContext("2d")!;
          ctx.fillStyle = "#000";
          ctx.fillStyle = css;
          ctx.fillRect(0, 0, 1, 1);
          const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
          return [r, g, b] as [number, number, number];
        };
        return { fg: sample(getComputedStyle(el).color), bg: sample(getComputedStyle(plate).backgroundColor) };
      });
      expect(contrast(colors.fg, colors.bg), `${colors.fg.join(",")} on ${colors.bg.join(",")}`).toBeGreaterThanOrEqual(4.5);
      const results = await new AxeBuilder({ page }).analyze();
      const contrastHits = results.violations.filter((v) => v.id === "color-contrast");
      expect(contrastHits, "landing color-contrast").toEqual([]);
      await page.screenshot({ animations: "disabled", caret: "initial", path: `e2e/artifacts/r-24/landing-${theme}-${width}.png` });
    });
  }
}
