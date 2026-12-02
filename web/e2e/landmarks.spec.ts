import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme } from "./helpers/prefs";
import type { Lang } from "../src/i18n/dictionaries";

const langs: Lang[] = ["es", "en"];

for (const lang of langs) {
  for (const theme of ["dark", "light"] as const) {
    test(`R-25 each public page has one main (${lang}, ${theme})`, async ({ page }, info) => {
      const phone = info.project.name === "phone";
      const width = phone ? 390 : 1440;
      await page.setViewportSize({ width, height: phone ? 844 : 900 });
      await setLang(page, lang);
      await setTheme(page, theme);
      await page.goto("/");
      await expect(page.locator("main")).toHaveCount(1);
      await page.screenshot({ animations: "disabled", caret: "initial", path: `e2e/artifacts/r-25/home-${lang}-${theme}-${width}.png` });
      await page.goto("/request-access");
      await expect(page.locator("main")).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.screenshot({ animations: "disabled", caret: "initial", path: `e2e/artifacts/r-25/access-${lang}-${theme}-${width}.png` });
    });
  }
}

// Each of these renders without a session. /verify/a/b matches no route, so it
// is the site-scope not-found screen.
const publicScreens = [
  { name: "login", path: "/login" },
  { name: "forgot", path: "/forgot-password" },
  { name: "reset", path: "/reset/no-such-token" },
  { name: "activate", path: "/activate/no-such-token" },
  { name: "verify", path: "/verify/no-such-code" },
  { name: "offline", path: "/offline" },
  { name: "not-found", path: "/verify/a/b" },
];

for (const lang of langs) {
  test(`R-25 the auth, certificate, offline and not-found screens have one main (${lang})`, async ({ page, consoleGuard }) => {
    consoleGuard.allow(/status of 404.*\/verify\/a\/b/);
    await setLang(page, lang);
    for (const screen of publicScreens) {
      await page.goto(screen.path);
      await expect(page.getByRole("heading", { level: 1 }), screen.name).toBeVisible();
      await expect(page.locator("main"), screen.name).toHaveCount(1);
    }
  });
}

test("R-25 a missing page inside the app keeps the shell's single main", async ({ page, consoleGuard }) => {
  consoleGuard.allow(/status of 404/);
  await loginAs(page, "admin");
  await page.goto("/app/projects/no-such-site");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("main")).toHaveCount(1);
});
