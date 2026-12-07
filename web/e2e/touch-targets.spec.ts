import type { Locator } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";
import { OBRA, follow, startsWith } from "./helpers/partida";
import { assertLocalDatabase } from "./setup/carga-load";

// R-21: the controls the critique named are at least 44x44 on a phone.
// "Marcar leída" is now the row's Hecho button, plus Marcar leídas once a row
// is selected. Desktop density stays as it is.

const langs: Lang[] = ["es", "en"];

const prisma = new PrismaClient();
test.afterAll(() => prisma.$disconnect());
const CONCLUDED = "R-21 partida concluida";

/** The Reabrir/Editar/Firmar targets need a concluded, still unsigned partida
 * in Cocina. A fresh database (CI) has none, so make one once and keep it, like
 * the fixture. On a reused local database it may have been reopened or signed
 * since: conclude it again from now. Signatures are append-only and are never
 * removed; a signature older than the conclusion no longer counts (the same
 * rule as Pendientes). */
async function ensureConcludedPartida() {
  assertLocalDatabase();
  const segment = await prisma.segment.findFirst({
    where: { name: "Cocina", project: { name: OBRA } },
    select: { id: true, projectId: true },
  });
  if (!segment) throw new Error(`Run the @setup fixture first: no Cocina block in ${OBRA}.`);
  const existing = await prisma.partida.findFirst({
    where: { segmentId: segment.id, name: CONCLUDED, deletedAt: null },
    select: { id: true, completedAt: true, signatures: { select: { signedAt: true } } },
  });
  if (!existing) {
    await prisma.partida.create({
      data: { projectId: segment.projectId, segmentId: segment.id, name: CONCLUDED, progressPct: 100, completedAt: new Date() },
    });
    return;
  }
  const done = existing.completedAt;
  const signed = done !== null && existing.signatures.some((s) => s.signedAt >= done);
  if (done === null || signed) {
    await prisma.partida.update({ where: { id: existing.id }, data: { progressPct: 100, completedAt: new Date(Date.now() + 1000) } });
  }
}

async function expectTarget(locator: Locator, name: string) {
  await expect(locator, name).toBeVisible();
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
      await ensureConcludedPartida();
      await loginAs(page, "admin");

      await page.goto("/app");
      await follow(page, startsWith(OBRA));
      await follow(page, startsWith("Cocina"));

      const summary = page.locator(".partida-filter-bar summary");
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
  await page.goto("/app");
  await follow(page, startsWith(OBRA));
  await follow(page, startsWith("Cocina"));
  expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches), "coarse pointer").toBe(true);
  await expectTarget(page.locator(".partida-filter-bar summary"), "Filtrar");
});
