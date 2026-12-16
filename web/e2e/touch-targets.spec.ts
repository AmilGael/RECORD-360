import type { Locator } from "@playwright/test";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";
import { OBRA, follow, startsWith } from "./helpers/partida";
import { CONCLUDED_PARTIDA, ensureCocinaFixture } from "./helpers/cocina-fixture";
import { assertNoHorizontalOverflow } from "./helpers/watch";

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

async function expectFontFloor(locator: Locator, name: string) {
  await expect(locator, name).toBeVisible();
  const size = await locator.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(size, `${name} font-size >= 16px`).toBeGreaterThanOrEqual(16);
}

test("R-21 coarse-pointer 44px controls and 16px input floor on phone at 360px", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "needs the coarse pointer of the touch project");
  await page.setViewportSize({ width: 360, height: 800 });
  await setLang(page, "es");
  await setTheme(page, "light");

  // Auth input 16px floor and 360px layout check
  await page.goto("/login");
  await expectFontFloor(page.locator(".raphel-auth .input").first(), "auth .input");
  await assertNoHorizontalOverflow(page, "login 360px");

  await loginAs(page, "admin");
  await page.goto("/app/obras");
  await follow(page, startsWith(OBRA));
  const obraUrl = new URL(page.url()).pathname;

  // Breadcrumbs and Obra search input
  await expectTarget(page.locator(".breadcrumbs-link").first(), "breadcrumbs-link");
  await expectFontFloor(page.locator(".search-input").first(), "obra .search-input");
  await assertNoHorizontalOverflow(page, "obra 360px");

  // Segmented toggle items on bloque Recordatorios space
  await follow(page, startsWith("Cocina"));
  const blockUrl = new URL(page.url());
  blockUrl.searchParams.set("space", "recordatorios");
  await page.goto(blockUrl.toString());
  const segItems = page.locator(".seg-toggle-item");
  const segCount = await segItems.count();
  expect(segCount, "seg-toggle-item present").toBeGreaterThan(0);
  for (let i = 0; i < segCount; i++) {
    await expectTarget(segItems.nth(i), `seg-toggle-item ${i}`);
  }
  await assertNoHorizontalOverflow(page, "recordatorios 360px");

  // Informes inputs (textarea, LocaleDateInput) and CustomSelect options
  await page.goto(`${obraUrl}/informes`);
  await expectFontFloor(page.locator("textarea.input").first(), "informes textarea.input");
  await expectFontFloor(page.locator(".date-field input.input").first(), "informes date .input");
  const selectTrigger = page.locator(".ui-select-trigger").first();
  await selectTrigger.click();
  await expectTarget(page.locator(".ui-select-option").first(), "ui-select-option");
  const selectSearch = page.locator(".ui-select-search input");
  if (await selectSearch.isVisible()) {
    await expectFontFloor(selectSearch, "ui-select-search input");
  }
  await page.keyboard.press("Escape");
  await assertNoHorizontalOverflow(page, "informes 360px");

  // Standalone .icon-action outside overflow panel on Admin directory
  await page.goto("/app/admin");
  const iconAction = page.locator(".icon-action").filter({ visible: true }).first();
  await expectTarget(iconAction, "admin .icon-action");
  await assertNoHorizontalOverflow(page, "admin 360px");

  // Command palette input and items
  await page.keyboard.press("ControlOrMeta+k");
  await expectFontFloor(page.locator(".cmdk-input"), "cmdk-input");
  await expectTarget(page.locator(".cmdk-item").first(), "cmdk-item");
  await page.keyboard.press("Escape");
});
