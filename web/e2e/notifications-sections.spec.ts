import { mkdir } from "node:fs/promises";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/guards";
import { signOut } from "./helpers/auth";
import { createOwnCompany } from "./helpers/own-company";
import { setLang, setTheme, type Theme } from "./helpers/prefs";
import { dictionaries, type Lang } from "../src/i18n/dictionaries";
import {
  PARTIDA,
  fillAndSubmit,
  resolvePendingRow,
  sdLocalInput,
  sealedCard,
  escapeRe,
} from "./helpers/partida";
import { assertLocalDatabase } from "./setup/carga-load";

// The section counts are exact, so every test owns its inbox: a throwaway
// company with an admin, a resident assigned to its obra, and a partida named
// like the shared e2e one. The demo resident's inbox also receives the
// reminders other specs resolve, which would move these counts mid-test.

const prisma = new PrismaClient();
test.afterAll(() => prisma.$disconnect());

type Inbox = Awaited<ReturnType<typeof createInbox>>;

// Each test's inbox is removed after it, pass or fail.
const created: Inbox[] = [];
test.afterEach(async () => {
  while (created.length) await created.pop()!.remove();
});

async function ownInbox(stamp: string): Promise<Inbox> {
  const inbox = await createInbox(`${stamp}-${Date.now()}`);
  created.push(inbox);
  return inbox;
}

async function createInbox(stamp: string) {
  assertLocalDatabase();
  const own = await createOwnCompany(prisma, stamp);
  const residentPassword = "inbox-resident-e2e-1234";
  const resident = await prisma.user.create({
    data: {
      companyId: own.company.id, email: `inbox-res-${stamp}@e2e.local`, name: "Residente E2E", role: "RESIDENT",
      emailVerifiedAt: new Date(), passwordHash: await bcrypt.hash(residentPassword, 4),
    },
  });
  await prisma.projectAssignment.create({ data: { projectId: own.project.id, userId: resident.id, role: "RESIDENT" } });
  const segment = await prisma.segment.create({ data: { projectId: own.project.id, name: "Sala" } });
  const partida = await prisma.partida.create({ data: { projectId: own.project.id, segmentId: segment.id, name: PARTIDA } });

  async function loginResident(page: Page, lang: Lang) {
    const t = dictionaries[lang];
    await page.goto("/login");
    await page.getByLabel(t.login.email, { exact: true }).fill(resident.email);
    await page.getByLabel(t.login.password, { exact: true }).fill(residentPassword);
    await page.getByRole("button", { name: t.login.submit }).click();
    await page.waitForURL((url) => url.pathname.startsWith("/app"));
  }

  async function remove() {
    await prisma.notification.deleteMany({ where: { userId: resident.id } });
    await prisma.user.delete({ where: { id: resident.id } });
    await own.remove();
  }

  return { own, resident, partida, loginResident, remove };
}

const langs: Lang[] = ["es", "en"];
const themes: Theme[] = ["dark", "light"];
// New notifications render in the reader's language (owner decision A).
const reminderTitle = (t: (typeof dictionaries)[Lang]) => t.notificationMessages.reminderResolved.replace("{name}", PARTIDA);

test.use({ timezoneId: "America/Santo_Domingo" });

function sectionName(template: string, count: number | string = "\\d+") {
  const countSource = typeof count === "number" ? String(count) : count;
  return new RegExp(`^${escapeRe(template).replace("\\{count\\}", countSource)}$`);
}

/** Unread rows counted on the "Actividad" lane tab (reminders live there). */
async function activityUnread(page: Page, t: (typeof dictionaries)["es"]): Promise<number> {
  const tab = page.getByRole("navigation", { name: t.notifications.lanesLabel })
    .getByRole("link", { name: new RegExp(`^${escapeRe(t.notifications.laneActivity)}`) });
  await expect(tab).toBeVisible();
  const pill = tab.locator(".sidebar-pill");
  return (await pill.count()) === 0 ? 0 : Number((await pill.textContent())?.trim());
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
}

async function seedResidentReminders(
  page: Page,
  t: (typeof dictionaries)["es"],
  lang: Lang,
  inbox: Inbox,
  stamp: string,
  count: number,
) {
  await inbox.own.login(page, lang);
  await page.goto(`/app/partidas/${inbox.partida.id}`);
  await settle(page);
  await expect(page.getByRole("heading", { level: 1, name: PARTIDA })).toBeVisible();
  const texts = Array.from({ length: count }, (_, i) => `Q6 aviso ${i + 1} ${stamp}`);
  for (const [i, text] of texts.entries()) {
    await fillAndSubmit(page, t, text, sdLocalInput(2 + i));
    await expect(sealedCard(page, text)).toBeVisible({ timeout: 30_000 });
  }
  await page.goto("/app/pending?kind=reminder");
  await settle(page);
  for (const text of texts) {
    await resolvePendingRow(page, t, page.locator(".inbox-row").filter({ hasText: text }));
  }

  await signOut(page);
  await inbox.loginResident(page, lang);
  await page.goto("/app/notifications?type=reminder.resolved");
  await settle(page);
}

async function stampWindow(page: Page) {
  await page.evaluate(() => {
    (window as unknown as { __r360Keep?: number }).__r360Keep = 1;
  });
}

async function windowKept(page: Page) {
  expect(await page.evaluate(() => (window as unknown as { __r360Keep?: number }).__r360Keep)).toBe(1);
}

for (const lang of langs) {
  const t = dictionaries[lang];

  for (const theme of themes) {
    test(`unread and read sections, open marks read (${lang}, ${theme})`, async ({ page }, info) => {
      test.setTimeout(180_000);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await setLang(page, lang);
      await setTheme(page, theme);
      await mkdir("e2e/artifacts/notifications-sections", { recursive: true });
      const shot = (name: string) =>
        `e2e/artifacts/notifications-sections/${lang}-${theme}-${info.project.name}-${name}.png`;

      const inbox = await ownInbox(`ns-open-${info.project.name}-${lang}-${theme}`);
      await seedResidentReminders(page, t, lang, inbox, `${info.project.name} ${lang} ${theme} ${Date.now()}`, 2);

      const unreadTwo = page.getByRole("region", { name: sectionName(t.notifications.unreadSection, 2) });
      await expect(unreadTwo).toBeVisible({ timeout: 30_000 });
      const unreadLink = unreadTwo.getByRole("link", { name: reminderTitle(t) });
      await expect(unreadLink).toHaveCount(2);

      const rows = unreadTwo.locator(".notif-row");
      await rows.nth(1).scrollIntoViewIfNeeded();
      await expect(unreadLink).toHaveCount(2);
      await page.screenshot({ path: shot("unread"), fullPage: true });

      const badgeBefore = await activityUnread(page, t);
      expect(badgeBefore).toBeGreaterThanOrEqual(2);

      await stampWindow(page);
      const markReadPost = page.waitForResponse((r) => r.request().method() === "POST" && Boolean(r.request().headers()["next-action"]));
      await unreadLink.first().click();
      await expect(page).toHaveURL(/\/app\/partidas\//);
      await expect(page.getByRole("heading", { level: 1, name: PARTIDA })).toBeVisible();
      await windowKept(page);
      await markReadPost;

      await page.goBack();
      await expect(page).toHaveURL(/\/app\/notifications/);
      await expect(page.getByRole("heading", { level: 1, name: t.notifications.title })).toBeVisible();
      const unreadOne = page.getByRole("region", { name: sectionName(t.notifications.unreadSection, 1) });
      const readRegion = page.getByRole("region", { name: sectionName(t.notifications.readSection) });
      await expect(unreadOne.getByRole("link", { name: reminderTitle(t) })).toHaveCount(1);
      await expect(readRegion.getByRole("link", { name: reminderTitle(t) }).first()).toBeVisible();
      await page.screenshot({ path: shot("after-back"), fullPage: true });

      await expect.poll(async () => activityUnread(page, t)).toBe(badgeBefore - 1);
    });
  }

  test(`Volver after opening puts the row under Leídas (${lang})`, async ({ page }, info) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await setLang(page, lang);
    await setTheme(page, "dark");

    const inbox = await ownInbox(`ns-volver-${info.project.name}-${lang}`);
    await seedResidentReminders(page, t, lang, inbox, `volver ${info.project.name} ${lang} ${Date.now()}`, 1);

    const unread = page.getByRole("region", { name: sectionName(t.notifications.unreadSection, 1) });
    await expect(unread).toBeVisible({ timeout: 30_000 });
    const unreadLink = unread.getByRole("link", { name: reminderTitle(t) });
    await expect(unreadLink).toHaveCount(1);
    const badgeBefore = await activityUnread(page, t);

    await stampWindow(page);
    const markReadPost = page.waitForResponse((r) => r.request().method() === "POST" && Boolean(r.request().headers()["next-action"]));
    await unreadLink.click();
    await expect(page).toHaveURL(/\/app\/partidas\//);
    await expect(page.getByRole("heading", { level: 1, name: PARTIDA })).toBeVisible();
    await windowKept(page);
    await markReadPost;

    await page.getByRole("button", { name: t.nav.backAria }).click();
    await expect(page).toHaveURL(/\/app\/notifications/);
    await expect(page.getByRole("heading", { level: 1, name: t.notifications.title })).toBeVisible();
    await windowKept(page);
    const readRegion = page.getByRole("region", { name: sectionName(t.notifications.readSection) });
    await expect(page.getByRole("region", { name: sectionName(t.notifications.unreadSection, 0) })).toBeVisible();
    await expect(readRegion.getByRole("link", { name: reminderTitle(t) }).first()).toBeVisible();
    await expect.poll(async () => activityUnread(page, t)).toBe(badgeBefore - 1);
  });

  test(`middle-click does not mark an unread title read (${lang})`, async ({ page }, info) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await setLang(page, lang);
    await setTheme(page, "dark");

    const inbox = await ownInbox(`ns-middle-${info.project.name}-${lang}`);
    await seedResidentReminders(page, t, lang, inbox, `middle ${info.project.name} ${lang} ${Date.now()}`, 1);

    const unread = page.getByRole("region", { name: sectionName(t.notifications.unreadSection, 1) });
    await expect(unread).toBeVisible({ timeout: 30_000 });
    const unreadLink = unread.getByRole("link", { name: reminderTitle(t) });
    await expect(unreadLink).toHaveCount(1);
    const badgeBefore = await activityUnread(page, t);

    const extraPage = page.context().waitForEvent("page", { timeout: 5_000 }).catch(() => null);
    await unreadLink.click({ button: "middle" });
    const opened = await extraPage;
    if (opened) await opened.close();

    await page.reload();
    await settle(page);
    await expect(page.getByRole("region", { name: sectionName(t.notifications.unreadSection, 1) }).getByRole("link", { name: reminderTitle(t) })).toHaveCount(1);
    expect(await activityUnread(page, t)).toBe(badgeBefore);
  });
}
