import { test, expect } from "./helpers/guards";
import { loginAs } from "./helpers/auth";
import { setLang, setTheme } from "./helpers/prefs";
import { fillAndSubmit, openTestPartida, sealedCard } from "./helpers/partida";
import { PrismaClient } from "@prisma/client";
import { dictionaries } from "../src/i18n/dictionaries";

for (const lang of ["es", "en"] as const) {
  const t = dictionaries[lang];
  for (const theme of ["dark", "light"] as const) {
    test(`queued entry survives failures and can sync now (${lang}, ${theme})`, async ({ page, consoleGuard }, info) => {
      consoleGuard.allow(/^console\.error: Failed to load resource: the server responded with a status of 503/);
      if (info.project.name === "desktop") await page.setViewportSize({ width: 1440, height: 900 });
      await setLang(page, lang);
      await setTheme(page, theme);
      await loginAs(page, "resident");
      await openTestPartida(page, t);
      const partidaUrl = page.url();
      const requestStarts: number[] = [];
      let accept = false;
      await page.route("**/api/offline/registros", (route) => {
        requestStarts.push(Date.now());
        return accept ? route.continue() : route.fulfill({ status: 503, json: { errorCode: "generic" } });
      });

      const text = `Reintento ${lang} ${theme} ${info.project.name} ${Date.now()}`;
      await fillAndSubmit(page, t, text);
      const bar = page.locator(".offline-sync-bar");
      const count = lang === "es" ? "1 registro sin sincronizar" : "1 unsynced entry";
      await expect(bar).toContainText(count);
      const entry = page.locator(".queued-entry").filter({ hasText: text });
      await expect(entry).toContainText(t.offlineCapture.pendingOne);
      await expect(entry).toContainText(t.offlineCapture.errorTitle);
      expect(requestStarts.length).toBeGreaterThanOrEqual(3);
      expect(requestStarts[1] - requestStarts[0]).toBeGreaterThanOrEqual(1_500);
      expect(requestStarts[2] - requestStarts[1]).toBeGreaterThanOrEqual(3_500);
      await entry.scrollIntoViewIfNeeded();
      await expect(bar).toBeInViewport();
      await page.screenshot({ path: `e2e/artifacts/offline-sync/stuck-${lang}-${theme}-${info.project.name}.png` });

      await page.goto("/app");
      await expect(bar).toContainText(count);
      await page.goto(partidaUrl);
      await expect(entry).toContainText(text);

      accept = true;
      await bar.getByRole("button", { name: lang === "es" ? "Sincronizar ahora" : "Sync now", exact: true }).click();
      await expect(bar).toHaveCount(0);
      await expect(entry).toHaveCount(0);
      await expect(sealedCard(page, text)).toContainText(lang === "es" ? "Sincronizado" : "Synced");
      await expect(sealedCard(page, text)).toContainText(t.record.sealedNoLocation);
      await sealedCard(page, text).scrollIntoViewIfNeeded();
      await page.screenshot({ path: `e2e/artifacts/offline-sync/sealed-${lang}-${theme}-${info.project.name}.png` });
    });
  }
}

const t = dictionaries.es;
const endpoint = "**/api/offline/registros";

for (const control of ["global", "entry"] as const) {
  test(`a blocked upload can be retried from the ${control} control without reloading`, async ({ page, consoleGuard }) => {
    consoleGuard.allow(/^console\.error: Failed to load resource: the server responded with a status of 401/);
    await setLang(page, "es");
    await loginAs(page, "resident");
    await openTestPartida(page, t);
    await page.route(endpoint, (route) => route.fulfill({ status: 401 }));
    const text = `Auth retry ${control} ${Date.now()}`;
    await fillAndSubmit(page, t, text);
    const entry = page.locator(".queued-entry").filter({ hasText: text });
    await expect(entry).toContainText(t.offlineCapture.blockedTitle);
    await page.unroute(endpoint);

    const retry = control === "global"
      ? page.locator(".offline-sync-bar").getByRole("button", { name: t.offlineCapture.syncNow })
      : entry.getByRole("button", { name: t.offlineCapture.retry });
    await expect(retry).toBeEnabled({ timeout: 3000 });
    await retry.click();
    await expect(sealedCard(page, text)).toBeVisible();
    await expect(entry).toHaveCount(0);
  });
}

test("another tab's seal clears the queue and refreshes the original timeline", async ({ page, context, consoleGuard }, info) => {
  consoleGuard.allow(/^console\.error: Failed to load resource: the server responded with a status of 401/);
  await setLang(page, "es");
  await loginAs(page, "resident");
  await openTestPartida(page, t);
  await page.route(endpoint, (route) => route.fulfill({ status: 401 }));
  const text = `Other tab sync ${Date.now()}`;
  await fillAndSubmit(page, t, text);
  const entry = page.locator(".queued-entry").filter({ hasText: text });
  await expect(entry).toContainText(t.offlineCapture.blockedTitle);
  const other = await context.newPage();
  try {
    await other.goto(page.url());
    await expect(sealedCard(other, text)).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: t.composer.savedSealed })).toBeVisible({ timeout: 3500 });
    await expect(entry).toHaveCount(0);
    await expect(page.locator(".offline-sync-bar")).toHaveCount(0);
    await expect(sealedCard(page, text)).toBeVisible();
    await page.screenshot({ path: `e2e/artifacts/offline-sync/other-tab-${info.project.name}.png` });
  } finally {
    await other.close();
  }
});

test("a legacy file-type failure can drop the unsupported attachment and seal the original text and photo", async ({ page }, info) => {
  await setLang(page, "es");
  await loginAs(page, "resident");
  await openTestPartida(page, t);
  const text = `Recover legacy capture ${Date.now()}`;
  const partidaId = new URL(page.url()).pathname.split("/").pop()!;
  // Queued items are owner-scoped; ownerless ones never sync (belongsToUser).
  const prisma = new PrismaClient();
  const resident = await prisma.user
    .findFirstOrThrow({ where: { email: process.env.E2E_RESIDENT_EMAIL }, select: { id: true } })
    .finally(() => prisma.$disconnect());
  const userId = resident.id;
  await page.evaluate(({ text, partidaId, userId }) => new Promise<void>((resolve, reject) => {
    // The app has already opened this database at its current version.
    // A lower version is rejected. The registros store is still the one a
    // queued entry lives in after the upgrade.
    const request = indexedDB.open("raphl-offline");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("registros", "readwrite");
      tx.onerror = () => { db.close(); reject(tx.error); };
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.objectStore("registros").put({
        id: crypto.randomUUID(), partidaId, userId, text, status: "error", attempts: 0,
        clientCapturedAt: new Date().toISOString(),
        attachments: [
          { blob: new Blob(["bad"], { type: "video/webm" }), filename: "legacy.webm", contentType: "video/webm" },
          { blob: new Blob([Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0))], { type: "image/png" }), filename: "proof.png", contentType: "image/png" },
        ],
      });
    };
  }), { text, partidaId, userId });
  await page.evaluate(() => window.dispatchEvent(new Event("raphl:queue-changed")));
  const entry = page.locator(".queued-entry").filter({ hasText: text });
  await expect(entry).toBeVisible();
  const recover = entry.getByRole("button", { name: "Quitar archivos incompatibles" });
  await expect(recover).toBeVisible({ timeout: 3500 });
  await expect(entry).toContainText("legacy.webm");
  await expect(entry).not.toContainText("proof.png");
  await page.screenshot({ path: `e2e/artifacts/offline-sync/recover-file-${info.project.name}.png` });
  await recover.click();
  await expect(entry).toHaveCount(0);
  await expect(sealedCard(page, text).locator("img")).toHaveCount(1);
});
