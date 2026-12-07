import { PrismaClient } from "@prisma/client";
import { dictionaries } from "../src/i18n/dictionaries";
import { test, expect } from "./helpers/guards";
import { createOwnCompany } from "./helpers/own-company";
import { setLang, setTheme } from "./helpers/prefs";
import { assertNoHorizontalOverflow } from "./helpers/watch";
import { assertLocalDatabase } from "./setup/carga-load";

// R-06 (owner decision 2A): a concluded partida waits in Pendientes until it is
// signed, and again after it is reopened and concluded once more.

const prisma = new PrismaClient();
test.afterAll(() => prisma.$disconnect());

for (const lang of ["es", "en"] as const) {
  for (const theme of ["dark", "light"] as const) {
    test(`signature needed: conclude, sign from Pendientes, conclude again (${lang}, ${theme})`, async ({ page, baseURL }, info) => {
      expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
      assertLocalDatabase();
      const t = dictionaries[lang];
      const P = t.pendingWork;
      const width = info.project.name === "phone" ? 390 : 1440;
      await page.setViewportSize({ width, height: 900 });
      await setLang(page, lang);
      await setTheme(page, theme);

      const own = await createOwnCompany(prisma, `sig-${lang}-${theme}-${width}-${Date.now()}`);
      const shot = (name: string) =>
        page.screenshot({ animations: "disabled", fullPage: true, path: `e2e/artifacts/r-06/sig-${name}-${lang}-${theme}-${width}.png` });
      const posted = () => page.waitForResponse((r) => r.request().method() === "POST" && Boolean(r.request().headers()["next-action"]));
      const pill = page.locator('a.sidebar-link[href="/app/pending"] .sidebar-pill');
      const row = page.locator(".inbox-row").filter({ hasText: "Losa por firmar" });

      async function press(name: string) {
        const answered = posted();
        await page.getByRole("button", { name, exact: true }).click();
        expect((await answered).status()).toBe(200);
      }
      async function openPending() {
        await page.goto("/app/pending");
        await page.waitForLoadState("networkidle");
      }

      try {
        const partida = await prisma.partida.create({ data: { projectId: own.project.id, name: "Losa por firmar" } });
        await own.login(page, lang);
        await page.goto(`/app/partidas/${partida.id}`);
        await page.waitForLoadState("networkidle");
        await press(t.lifecycle.concludePartida);
        await expect(page.getByRole("button", { name: t.lifecycle.reopenPartida })).toBeVisible();

        await openPending();
        await expect(row).toContainText(`${P.typeSignature} ·`);
        await expect(row).toContainText(`${t.lifecycle.concludedOn}:`);
        await expect(pill).toHaveText("1");
        await assertNoHorizontalOverflow(page, "pending signature");
        await shot("pending");

        await row.getByRole("link", { name: t.signatures.sign, exact: true }).click();
        await page.waitForURL(`**/app/partidas/${partida.id}#firma`);
        await expect(page.locator("#firma")).toBeInViewport();
        await page.screenshot({ animations: "disabled", path: `e2e/artifacts/r-06/sig-section-${lang}-${theme}-${width}.png` });
        await page.locator("#sign-password").fill(own.password);
        await press(t.signatures.sign);
        await expect(page.getByText(t.signatures.signed)).toBeVisible();
        await expect(pill).toHaveCount(0);

        await openPending();
        await expect(page.locator(".empty-state")).toContainText(P.empty);

        await page.goto(`/app/partidas/${partida.id}`);
        await page.waitForLoadState("networkidle");
        await press(t.lifecycle.reopenPartida);
        await press(t.lifecycle.concludePartida);
        await openPending();
        await expect(row).toHaveCount(1);
        await expect(pill).toHaveText("1");
      } finally {
        await own.remove();
      }
    });
  }
}

for (const lang of ["es", "en"] as const) {
  test(`signature needed: a long list pages through (${lang})`, async ({ page, baseURL }, info) => {
    expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
    assertLocalDatabase();
    const t = dictionaries[lang];
    const width = info.project.name === "phone" ? 390 : 1440;
    await page.setViewportSize({ width, height: 900 });
    await setLang(page, lang);

    const own = await createOwnCompany(prisma, `long-${lang}-${width}-${Date.now()}`);
    try {
      await prisma.partida.createMany({
        data: Array.from({ length: 160 }, (_, i) => ({
          projectId: own.project.id, name: `Partida concluida número ${i + 1}`, progressPct: 100,
          completedAt: new Date(Date.now() - (i + 1) * 3_600_000),
        })),
      });
      await prisma.changeRequest.create({ data: { projectId: own.project.id, authorId: own.user.id, code: "SC-1", title: "Solicitud abierta" } });
      await own.login(page, lang);
      await page.goto("/app/pending");
      await page.waitForLoadState("networkidle");
      await expect(page.locator(".inbox-row")).toHaveCount(25);
      // The open request is not pushed off the first page by the signatures.
      await expect(page.locator(".inbox-row").first()).toContainText("SC-1");
      await expect(page.locator('a.sidebar-link[href="/app/pending"] .sidebar-pill')).toHaveText("161");
      await assertNoHorizontalOverflow(page, "pending long list");
      await page.screenshot({ animations: "disabled", fullPage: true, path: `e2e/artifacts/r-06/sig-long-${lang}-${width}.png` });

      await page.goto("/app/pending?page=7");
      await page.waitForLoadState("networkidle");
      await expect(page.locator(".inbox-row")).toHaveCount(11);
      await expect(page.getByText(new RegExp(`${t.pager.pageLabel} 7 ${t.pager.ofLabel} 7`, "i"))).toBeVisible();
    } finally {
      await own.remove();
    }
  });
}
