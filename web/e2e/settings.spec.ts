import { copyFile, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import bcrypt from "bcryptjs";
import { PrismaClient, type Role } from "@prisma/client";
import type { Page } from "@playwright/test";
import { dictionaries } from "../src/i18n/dictionaries";
import { generateRegistrationCode } from "../src/lib/project/registration-code";
import { projectTabHref } from "../src/lib/project/tabs";
import { test, expect } from "./helpers/guards";
import { assertNoNativeFileInput } from "./helpers/files";
import { setLang } from "./helpers/prefs";
import { assertNoHorizontalOverflow } from "./helpers/watch";
import { assertLocalDatabase } from "./setup/carga-load";

// /app/settings: every role reaches it, adds their own firma and edits their
// name; only ADMIN sees Empresa (the company seal), and the admin page and the
// informes notices point there. One throwaway company per run, so the real
// e2e accounts never gain a firma or a new name.

const prisma = new PrismaClient();
const t = dictionaries.es;
const PASSWORD = "settings-e2e-password-1234";
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

type Account = { id: string; email: string };
let companyId = "";
let projectId = "";
let sealKey = "";
let sealPath = "";
const accounts = {} as Record<"ADMIN" | "MANAGER" | "RESIDENT", Account>;

test.beforeAll(async () => {
  assertLocalDatabase();
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  // Seed a real PNG behind sealKey so /app/settings#empresa renders its <img> cleanly
  // and the informe form stays enabled until the firma check.
  sealKey = `e2e-seal-${stamp}.png`;
  sealPath = path.join(process.cwd(), ".uploads", sealKey);
  await mkdir(path.dirname(sealPath), { recursive: true });
  await copyFile(path.join(process.cwd(), "e2e/fixtures/firma.png"), sealPath);
  const company = await prisma.company.create({ data: { name: `E2E Ajustes ${stamp}`, sealKey } });
  companyId = company.id;
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  for (const role of ["ADMIN", "MANAGER", "RESIDENT"] as const satisfies readonly Role[]) {
    const user = await prisma.user.create({
      data: {
        companyId, role, passwordHash, emailVerifiedAt: new Date(),
        email: `settings-${role.toLowerCase()}-${stamp}@e2e.local`,
        name: `Ajustes ${role}`,
      },
    });
    accounts[role] = { id: user.id, email: user.email };
  }
  const project = await prisma.project.create({
    data: { companyId, name: `Obra Ajustes ${stamp}`, registrationCode: generateRegistrationCode() },
  });
  projectId = project.id;
  await prisma.projectAssignment.create({ data: { projectId, userId: accounts.RESIDENT.id, role: "RESIDENT" } });
});

test.afterAll(async () => {
  if (companyId) {
    await prisma.informe.deleteMany({ where: { project: { companyId } } });
    await prisma.notification.deleteMany({ where: { companyId } });
    await prisma.auditLog.deleteMany({ where: { companyId } });
    await prisma.project.deleteMany({ where: { companyId } });
    await prisma.user.deleteMany({ where: { companyId } });
    await prisma.company.delete({ where: { id: companyId } });
  }
  if (sealPath) {
    await rm(sealPath, { force: true });
  }
  await prisma.$disconnect();
});

test.beforeEach(({ baseURL }) => {
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
});

async function login(page: Page, role: keyof typeof accounts) {
  await setLang(page, "es");
  await page.goto("/login");
  await page.getByLabel(t.login.email, { exact: true }).fill(accounts[role].email);
  await page.getByLabel(t.login.password, { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: t.login.submit }).click();
  await page.waitForURL((url) => url.pathname.startsWith("/app"));
}

/** On the phone the sidebar lives in the drawer. */
async function openNav(page: Page) {
  const openMenu = page.getByRole("button", { name: t.sidebar.openMenu });
  if (await openMenu.isVisible()) await openMenu.click();
}

test.describe.configure({ mode: "serial" });

test("a resident reaches Settings from the sidebar and adds their firma", async ({ page }) => {
  await login(page, "RESIDENT");
  await openNav(page);
  await page.getByRole("link", { name: new RegExp(`^${escapeRe(t.nav.settings)}$`) }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/app\/settings/);
  await expect(page.getByRole("heading", { level: 1, name: t.settings.title })).toBeVisible();

  for (const id of ["perfil", "firma", "preferencias", "notificaciones", "seguridad"]) {
    await expect(page.locator(`#${id}`)).toBeVisible();
  }
  await expect(page.locator("#empresa")).toHaveCount(0);
  await assertNoNativeFileInput(page, "settings");
  await assertNoHorizontalOverflow(page, "settings");

  const firma = page.locator("#firma");
  await expect(firma).toContainText(t.settings.firmaMissing);
  await firma.locator("input[type=file]").setInputFiles("e2e/fixtures/firma.png");
  await firma.getByRole("button", { name: t.settings.save }).click();
  await expect(firma).toContainText(t.settings.firmaOnFile);
  await expect(firma.getByRole("img", { name: t.admin.currentSignature })).toBeVisible();

  const user = await prisma.user.findUniqueOrThrow({ where: { id: accounts.RESIDENT.id } });
  expect(user.signatureKey).toBeTruthy();
  expect(await prisma.auditLog.count({ where: { targetId: user.id, action: "signature.added" } })).toBe(1);
});

test("a resident renames themselves, and a blank name is refused", async ({ page }) => {
  await login(page, "RESIDENT");
  await page.goto("/app/settings#perfil");
  const perfil = page.locator("#perfil");
  await expect(perfil).toContainText(accounts.RESIDENT.email);

  const name = perfil.getByLabel(t.settings.profileName);
  await name.fill("   ");
  await perfil.getByRole("button", { name: t.settings.save }).click();
  await expect(perfil.getByRole("alert")).toHaveText(t.serverErrors.nameRequired);
  expect((await prisma.user.findUniqueOrThrow({ where: { id: accounts.RESIDENT.id } })).name).toBe("Ajustes RESIDENT");

  await perfil.getByLabel(t.settings.profileName).fill("Rosa Ajustes");
  await perfil.getByRole("button", { name: t.settings.save }).click();
  await expect(page.getByText(t.ui.savedChanges)).toBeVisible();
  await expect.poll(async () => (await prisma.user.findUniqueOrThrow({ where: { id: accounts.RESIDENT.id } })).name).toBe("Rosa Ajustes");
  // The sidebar card shows the new name and is itself the way back to Settings.
  await openNav(page);
  const railUser = page.locator("a.rail-user").filter({ visible: true }).first();
  await expect(railUser).toContainText("Rosa Ajustes");
  await expect(railUser).toHaveAttribute("href", "/app/settings");
});

test("the command palette lists Settings for a resident", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "the palette shortcut is a keyboard path");
  await login(page, "RESIDENT");
  await page.keyboard.press("ControlOrMeta+k");
  const option = page.getByRole("option", { name: t.nav.settings, exact: true });
  await expect(option).toBeVisible();
  await option.click();
  await expect(page).toHaveURL(/\/app\/settings/);
});

test("the missing-firma message in Informes links to Settings", async ({ page }) => {
  // The previous tests gave this resident a firma; take it away for this one.
  await prisma.user.update({ where: { id: accounts.RESIDENT.id }, data: { signatureKey: null } });
  await login(page, "RESIDENT");
  await page.goto(projectTabHref(projectId, "informes"));
  await page.getByLabel(t.informes.brief).fill("Informe de prueba de ajustes");
  await page.getByRole("radio", { name: new RegExp(escapeRe(t.archetypes.owner)) }).check({ force: true });
  await page.getByRole("button", { name: t.informes.generate }).click();
  const alert = page.locator("form").getByRole("alert");
  await expect(alert).toBeVisible();
  // Without an AI key the action stops before the firma check, as in informes-lifecycle.
  const text = (await alert.innerText()).trim();
  expect([`${t.informes.missingFirma} ${t.informes.goToSettings}`, t.serverErrors.informeNotConfigured]).toContain(text);
  if (text !== t.serverErrors.informeNotConfigured) {
    await expect(alert.getByRole("link", { name: t.informes.goToSettings })).toHaveAttribute("href", "/app/settings#firma");
  }
});

test.describe("empresa", () => {
  test("ADMIN sees the company seal in Settings, and the admin page links there", async ({ page }) => {
    await login(page, "ADMIN");
    await page.goto("/app/settings");
    const empresa = page.locator("#empresa");
    await expect(empresa).toBeVisible();
    await expect(empresa.getByRole("heading", { name: t.settings.companyTitle })).toBeVisible();
    await expect(empresa.locator("input[type=file][name=seal]")).toHaveCount(1);
    await expect(empresa.getByRole("button", { name: t.admin.sealUpload })).toBeVisible();

    await page.goto("/app/admin");
    await expect(page.locator("input[name=seal]")).toHaveCount(0);
    await expect(page.getByText(t.admin.sealMoved)).toBeVisible();
    await expect(page.getByRole("link", { name: t.admin.openSettings })).toHaveAttribute("href", "/app/settings#empresa");
  });

  test("MANAGER and RESIDENT see no Empresa section", async ({ page }) => {
    for (const role of ["MANAGER", "RESIDENT"] as const) {
      await page.context().clearCookies();
      await login(page, role);
      await page.goto("/app/settings");
      await expect(page.locator("#perfil")).toBeVisible();
      await expect(page.locator("#empresa"), role).toHaveCount(0);
    }
  });

  test("the missing-seal notice in Informes links ADMIN to Settings; others are told to ask an admin", async ({ page }) => {
    await prisma.company.update({ where: { id: companyId }, data: { sealKey: null } });
    try {
      await login(page, "ADMIN");
      await page.goto(projectTabHref(projectId, "informes"));
      const adminNote = page.getByRole("note").filter({ hasText: t.informes.noSealAdminNotice }).first();
      await expect(adminNote).toBeVisible();
      await expect(adminNote.getByRole("link", { name: t.informes.goToSettings })).toHaveAttribute("href", "/app/settings#empresa");

      await page.context().clearCookies();
      await login(page, "RESIDENT");
      await page.goto(projectTabHref(projectId, "informes"));
      await expect(page.getByRole("note").filter({ hasText: t.informes.noSealNotice }).first()).toBeVisible();
      await expect(page.getByRole("link", { name: t.informes.goToSettings })).toHaveCount(0);
    } finally {
      await prisma.company.update({ where: { id: companyId }, data: { sealKey } });
    }
  });
});
