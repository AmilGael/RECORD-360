import { PrismaClient } from "@prisma/client";
import type { Locator, Page } from "@playwright/test";
import { dictionaries } from "../src/i18n/dictionaries";
import { test, expect } from "./helpers/guards";
import { createOwnCompany } from "./helpers/own-company";
import { setLang, setTheme } from "./helpers/prefs";
import { assertNoHorizontalOverflow } from "./helpers/watch";
import { assertLocalDatabase } from "./setup/carga-load";

// AUDIT: signed-in screens show a plain seal label. The full hash stays one tap
// or keypress away.

const prisma = new PrismaClient();
test.afterAll(() => prisma.$disconnect());

const hex = (c: string) => c.repeat(64);
const FIRST = hex("a1");
const REPLY = hex("b2");
const SIGNATURE = hex("c3");
const HEAD = hex("d4");
const REQUEST = hex("e5");
const full = (pair: string) => pair.slice(0, 64);

/** No screen text may carry a cut hex digest, or the word HASH. */
async function noRawHash(page: Page, where: string) {
  const text = await page.locator("main").innerText();
  expect(text, `${where}: raw hash`).not.toMatch(/HASH|(a1){3}|(b2){3}|(c3){3}|(d4){3}|(e5){3}/i);
}

/** A key press before React attaches to the chip does nothing. */
async function hydrated(chip: Locator) {
  await expect.poll(() => chip.evaluate((el) => Object.keys(el).some((key) => key.startsWith("__react")))).toBe(true);
}

/** The chip starts closed, opens from the keyboard, and shows the whole value. */
async function opens(page: Page, chip: Locator, values: string[], phone: boolean, where: string) {
  await expect(chip, where).toHaveAttribute("aria-expanded", "false");
  const panel = page.locator(`[id="${await chip.getAttribute("aria-controls")}"]`);
  await expect(panel).toBeHidden();
  if (phone) {
    await chip.scrollIntoViewIfNeeded();
    expect((await chip.boundingBox())!.height, `${where}: chip height`).toBeGreaterThanOrEqual(43.99);
  }
  await hydrated(chip);
  await chip.focus();
  await page.keyboard.press("Enter");
  await expect(panel).toBeVisible();
  for (const value of values) await expect(panel).toContainText(value);
  await assertNoHorizontalOverflow(page, `${where} open`);
}

for (const lang of ["es", "en"] as const) {
  test(`seal labels replace raw hashes (${lang})`, async ({ page, baseURL }, info) => {
    expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
    assertLocalDatabase();
    test.setTimeout(120_000);
    const t = dictionaries[lang];
    const phone = info.project.name === "phone";
    const width = phone ? 390 : 1440;
    await page.setViewportSize({ width, height: 900 });
    await setLang(page, lang);
    await setTheme(page, lang === "es" ? "dark" : "light");
    const own = await createOwnCompany(prisma, `seal-${lang}-${width}-${Date.now()}`);
    const shot = (name: string) =>
      page.screenshot({ animations: "disabled", fullPage: true, path: `e2e/artifacts/audit/seal-${name}-${lang}-${width}.png` });
    const settle = async (url: string) => {
      await page.goto(url);
      await page.waitForLoadState("networkidle");
    };

    try {
      const projectId = own.project.id;
      const segment = await prisma.segment.create({ data: { projectId, name: "Torre" } });
      const partida = await prisma.partida.create({ data: { projectId, segmentId: segment.id, name: "Losa" } });
      const first = await prisma.registro.create({
        data: {
          partidaId: partida.id, authorId: own.user.id, text: "Vaciado terminado", prevHash: hex("0"), hash: full(FIRST),
          serverCreatedAt: new Date(Date.now() - 3 * 86_400_000), reminderDueAt: new Date(Date.now() - 86_400_000),
        },
      });
      await prisma.registro.create({
        data: {
          partidaId: partida.id, authorId: own.user.id, text: "Curado en marcha", prevHash: full(FIRST), hash: full(REPLY),
          serverCreatedAt: new Date(Date.now() - 2 * 86_400_000), replyToId: first.id,
        },
      });
      await prisma.signature.create({
        data: {
          companyId: own.company.id, partidaId: partida.id, signerId: own.user.id, signerName: own.user.name,
          signerRole: "ADMIN", chainHead: full(HEAD), seal: full(SIGNATURE),
        },
      });
      const request = await prisma.changeRequest.create({
        data: {
          projectId, code: "SC-1", title: "Cambiar acero", authorId: own.user.id, status: "INTEGRATED",
          resolvedById: own.user.id, resolvedAt: new Date(), resolutionNote: "Conforme", seal: full(REQUEST),
          segments: { create: [{ segmentId: segment.id }] },
        },
      });
      await own.login(page, lang);

      // Cuaderno: record cards, the reply quote and the signature.
      await settle(`/app/partidas/${partida.id}`);
      await noRawHash(page, "partida");
      const cards = page.locator(".record-card").filter({ has: page.locator(".record-seal") });
      await expect(cards).toHaveCount(2);
      const reply = cards.filter({ hasText: "Curado en marcha" });
      await opens(page, reply.locator(".record-seal").getByRole("button", { name: t.record.sealImmutable }), [full(REPLY)], phone, "record card");
      await opens(page, reply.locator(".reply-quote").getByRole("button", { name: t.signatures.sealLabel }), [full(FIRST)], phone, "reply quote");
      await opens(page, page.locator("#firma").getByRole("button", { name: t.signatures.sealLabel }), [full(SIGNATURE), t.signatures.boundTo, full(HEAD)], phone, "signature");
      await shot("partida");

      // The correction banner names the entry by date and text.
      await settle(`/app/partidas/${partida.id}?correctionOf=${first.id}`);
      const banner = page.locator("#composer .composer-target");
      await expect(banner).toContainText("Vaciado terminado");
      await expect(banner).toContainText(lang === "es" ? "Corrigiendo" : "Correcting");
      await noRawHash(page, "correction banner");
      await opens(page, banner.getByRole("button", { name: t.signatures.sealLabel }), [full(FIRST)], phone, "correction banner");
      await shot("correction");

      // Bloque spaces: the Cuaderno list and the reminders list.
      for (const space of ["cuaderno", "recordatorios"]) {
        await settle(`/app/projects/${projectId}?block=${segment.id}&space=${space}`);
        const panel = page.locator(".space-panel");
        await expect(panel).toContainText("Vaciado terminado");
        await noRawHash(page, space);
        const row = panel.locator(".cr-row").filter({ hasText: "Vaciado terminado" });
        await opens(page, row.getByRole("button", { name: t.signatures.sealLabel }), [full(FIRST)], phone, space);
        await shot(space);
      }

      // Requests: the list row and the detail.
      await settle(`/app/projects/${projectId}/solicitudes`);
      await noRawHash(page, "request list");
      await opens(page, page.locator(".cr-row").getByRole("button", { name: t.changes.seal }), [full(REQUEST)], phone, "request list");
      await shot("requests");
      await settle(`/app/projects/${projectId}/cambios/${request.id}`);
      await noRawHash(page, "request detail");
      await opens(page, page.locator(".cr-detail").getByRole("button", { name: t.changes.seal }), [full(REQUEST)], phone, "request detail");
      await shot("request");
    } finally {
      await own.remove();
    }
  });
}
