import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme } from "./helpers/prefs";
import { BLOQUE, OBRA, PARTIDA, follow, openCuaderno, openPanelMenu, selectPartida, startsWith } from "./helpers/partida";
import { dictionaries } from "../src/i18n/dictionaries";

for (const lang of ["es", "en"] as const) {
  const t = dictionaries[lang];
  for (const theme of ["dark", "light"] as const) {
    test(`partida layout, archive confirmation and signature form (${lang}, ${theme})`, async ({ page }, info) => {
      const phone = info.project.name === "phone";
      if (!phone) await page.setViewportSize({ width: 1440, height: 900 });
      await setLang(page, lang);
      await setTheme(page, theme);
      await loginAs(page, "admin");
      await page.goto("/app/obras");
      await follow(page, startsWith(OBRA));
      await follow(page, startsWith(BLOQUE));
      await selectPartida(page, PARTIDA);
      const panel = page.getByRole("dialog", { name: PARTIDA });
      await expect(panel.getByRole("heading", { level: 2 })).toHaveCSS("-webkit-line-clamp", "2");
      if (phone) {
        await openPanelMenu(panel, t);
        // The menu pops in from scale(0.98): measure once it has settled.
        await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
        const edit = await panel.getByText(t.project.editPartida, { exact: true }).boundingBox();
        expect(edit?.height).toBeGreaterThanOrEqual(44);
      }
      await page.screenshot({ animations: "disabled", path: `e2e/artifacts/partida-detail/sheet-${lang}-${theme}-${info.project.name}.png` });
      await openCuaderno(page, t, PARTIDA);
      const timeline = page.locator(".partida-timeline");
      const rail = page.locator(".partida-details");
      await expect(rail.getByRole("heading", { name: t.signatures.title })).toBeVisible();
      if (!phone) expect((await rail.boundingBox())!.x).toBeGreaterThan((await timeline.boundingBox())!.x);
      await expect(page.getByRole("button", { name: startsWith(t.composer.submit) })).toHaveClass(/btn-accent/);
      const archive = lang === "es" ? "Archivar" : "Archive";
      await expect(page.getByRole("button", { name: archive, exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: t.project.moreActions }).click();
      await page.getByRole("button", { name: archive, exact: true }).click();
      const dialog = page.getByRole("dialog");
      const submit = dialog.getByRole("button", { name: archive, exact: true });
      await expect(submit).toBeDisabled();
      await dialog.getByRole("textbox").fill("incorrect");
      await expect(submit).toBeDisabled();
      await dialog.getByRole("textbox").fill(archive.toUpperCase());
      await expect(submit).toBeEnabled();
      await page.screenshot({ path: `e2e/artifacts/partida-detail/archive-${lang}-${theme}-${info.project.name}.png` });
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await page.keyboard.press("Escape");
      await page.screenshot({ path: `e2e/artifacts/partida-detail/page-${lang}-${theme}-${info.project.name}.png` });
      // exact: the show-password toggle's label also contains the word.
      const password = rail.getByLabel(t.signatures.password, { exact: true });
      const form = rail.locator("form").filter({ has: page.getByLabel(t.signatures.password, { exact: true }) });
      await expect(form).toHaveCSS("border-top-width", "1px");
      await expect(password).toHaveAttribute("type", "password");
      await expect(password).toHaveCSS("border-top-width", "1px");
      await expect(form.getByLabel(t.signatures.statement)).toBeVisible();
      const sign = form.getByRole("button", { name: t.signatures.sign, exact: true });
      await expect(sign).toHaveClass(/btn-ghost/);
      await sign.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `e2e/artifacts/partida-detail/signature-${lang}-${theme}-${info.project.name}.png` });
    });
  }
}
