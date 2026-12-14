import type { Locator } from "@playwright/test";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";
import { OBRA, follow, startsWith } from "./helpers/partida";
import { CONCLUDED_PARTIDA, ensureCocinaFixture } from "./helpers/cocina-fixture";

// R-21: the controls the critique named are at least 44x44 on a phone.
// "Marcar leída" is now the row's Hecho button, plus Marcar leídas once a row
// is selected. Desktop density stays as it is.

const langs: Lang[] = ["es", "en"];

test.beforeAll(ensureCocinaFixture);
const CONCLUDED = CONCLUDED_PARTIDA;

async function expectTarget(locator: Locator, name: string) {
  await expect(locator, name).toBeVisible();
  // Menus pop in with a short scale animation; measure the settled box, not a
  // frame of the entrance (44px at scale 0.98 reads 43.12).
  await locator.evaluate((el) =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => {
          const target = (a.effect as KeyframeEffect | null)?.target;
          return target instanceof Element && target.contains(el) && Number.isFinite(a.effect?.getComputedTiming().iterations ?? Infinity);
        })
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  const box = await locator.boundingBox();
  expect(box, name).toBeTruthy();
  // Layout can report 43.99994 for a 44px box after a fractional offset.
  expect(Math.round(box!.width * 100) / 100, `${name} width`).toBeGreaterThanOrEqual(44);
  expect(Math.round(box!.height * 100) / 100, `${name} height`).toBeGreaterThanOrEqual(44);
}

/** What assistive tech is told, read from Chromium's accessibility tree. */
async function disclosureState(summary: Locator) {
  const cdp = await summary.page().context().newCDPSession(summary.page());
  await summary.evaluate((el) => el.setAttribute("data-ax-probe", ""));
  const { result } = await cdp.send("Runtime.evaluate", { expression: "document.querySelector('[data-ax-probe]')" });
  const { nodes } = await cdp.send("Accessibility.getPartialAXTree", { objectId: result.objectId!, fetchRelatives: false });
  await summary.evaluate((el) => el.removeAttribute("data-ax-probe"));
  await cdp.detach();
  return {
    role: nodes[0].role?.value,
    name: nodes[0].name?.value,
    expanded: nodes[0].properties?.find((p) => p.name === "expanded")?.value.value,
  };
}

for (const lang of langs) {
  const t = dictionaries[lang];
  for (const theme of ["dark", "light"] as const) {
    test(`R-21 phone controls are 44px targets (${lang}, ${theme})`, async ({ page }, info) => {
      const phone = info.project.name === "phone";
      const width = phone ? 390 : 1440;
      await page.setViewportSize({ width, height: phone ? 844 : 900 });
      await setLang(page, lang);
      await setTheme(page, theme);
      await loginAs(page, "admin");

      await page.goto("/app/obras");
      await follow(page, startsWith(OBRA));
      await follow(page, startsWith("Cocina"));

      const summary = page.locator(".partida-filter-bar .ui-disclosure-trigger");
      if (phone) await expectTarget(summary, "Filtrar");
      await summary.click();
      const submit = page.locator(".partida-filter-bar button[type='submit']");
      const clear = page.getByRole("link", { name: t.project.clear, exact: true });
      await page.getByPlaceholder(t.project.searchPartidas).fill("a");
      if (phone) {
        await expectTarget(submit, "Filtrar submit");
        await expectTarget(clear, "Limpiar");
      }
      await page.screenshot({ animations: "disabled", path: `e2e/artifacts/r-21/filter-${lang}-${theme}-${width}.png` });

      await page.getByRole("link", { name: t.project.clear, exact: true }).click();
      await page.waitForLoadState("networkidle");
      // Concluidas starts collapsed (the search above is cleared): its summary is a native disclosure and a 44px target on a phone.
      const group = page.locator("details.partida-group > summary");
      await expect(group).toContainText(t.project.groupConcluded);
      await expect(page.locator("details.partida-group")).not.toHaveAttribute("open", "");
      if (phone) await expectTarget(group, "Concluidas");
      await group.click();
      const concluded = page.getByRole("button", { name: startsWith(CONCLUDED) });
      await expect(concluded).toBeVisible();
      // A long bloque shows one-line rows; they are still 44px tall on a phone.
      if (phone) await expectTarget(page.locator(".partida-card.is-row .partida-card-btn").first(), "Fila de partida");
      await concluded.click();
      const panel = page.getByRole("dialog");
      const menu = panel.getByRole("button", { name: t.project.moreActions, exact: true });
      if (phone) await expectTarget(menu, "Más acciones");
      else await expect(menu).toBeVisible();
      await menu.click();
      const reopen = panel.getByRole("button", { name: t.lifecycle.reopenPartida, exact: true });
      // A native disclosure, not role="button": ARIA in HTML allows no role on a summary.
      const edit = page.locator("details.inline-edit > summary", { hasText: t.project.editPartida });
      const sign = panel.getByRole("link", { name: t.signatures.sign, exact: true });
      if (phone) {
        await expectTarget(reopen, "Reabrir partida");
        await expectTarget(edit, "Editar partida");
        await expectTarget(sign, "Firmar");
      } else {
        await expect(reopen).toBeVisible();
        await expect(edit).toBeVisible();
        await expect(sign).toBeVisible();
      }
      await expect(edit).not.toHaveAttribute("role");
      expect(await disclosureState(edit)).toEqual({ role: "DisclosureTriangle", name: t.project.editPartida, expanded: false });
      await edit.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("textbox", { name: t.project.rename })).toBeVisible();
      expect(await disclosureState(edit)).toEqual({ role: "DisclosureTriangle", name: t.project.editPartida, expanded: true });
      await page.screenshot({ animations: "disabled", path: `e2e/artifacts/r-21/partida-${lang}-${theme}-${width}.png` });

      await page.goto("/app/notifications?lane=activity");
      await page.waitForLoadState("networkidle");
      const doneName = new RegExp(`^${t.notifications.done.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:`);
      const done = page.getByRole("button", { name: doneName });
      const rows = Math.min(await done.count(), 3);
      expect(rows, "a row action is on the page").toBeGreaterThan(0);
      if (phone) {
        for (let i = 0; i < rows; i++) await expectTarget(done.nth(i), `Hecho ${i}`);
      }
      await page.getByRole("checkbox").first().check();
      const markRead = page.getByRole("button", { name: t.notifications.markReadSelected, exact: true });
      if (phone) await expectTarget(markRead, "Marcar leídas");
      else await expect(markRead).toBeVisible();
      await page.screenshot({ animations: "disabled", path: `e2e/artifacts/r-21/notifications-${lang}-${theme}-${width}.png` });
    });
  }
}

test("R-21 the filter disclosure is a 44px target on a wide touch screen", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "needs the coarse pointer of the touch project");
  await page.setViewportSize({ width: 900, height: 844 });
  await setLang(page, "es");
  await loginAs(page, "admin");
  await page.goto("/app/obras");
  await follow(page, startsWith(OBRA));
  await follow(page, startsWith("Cocina"));
  expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches), "coarse pointer").toBe(true);
  await expectTarget(page.locator(".partida-filter-bar .ui-disclosure-trigger"), "Filtrar");
});
