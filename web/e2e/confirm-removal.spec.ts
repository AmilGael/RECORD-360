import { PrismaClient } from "@prisma/client";
import { generateRegistrationCode } from "../src/lib/project/registration-code";
import { dictionaries } from "../src/i18n/dictionaries";
import { credentialsFor, loginAs } from "./helpers/auth";
import { test, expect } from "./helpers/guards";
import { setLang, setTheme } from "./helpers/prefs";
import { assertNoHorizontalOverflow } from "./helpers/watch";
import { assertLocalDatabase } from "./setup/carga-load";

// R-04: nobody leaves a team, and no obra is archived, on a single click.
// Runs against a throwaway obra so the demo fixture is never touched.

const prisma = new PrismaClient();
test.afterAll(() => prisma.$disconnect());

for (const lang of ["es", "en"] as const) {
  for (const theme of ["dark", "light"] as const) {
    test(`removing a member and archiving an obra ask first (${lang}, ${theme})`, async ({ page, baseURL }, info) => {
      expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
      assertLocalDatabase();
      const t = dictionaries[lang];
      const width = info.project.name === "phone" ? 390 : 1440;
      await page.setViewportSize({ width, height: 900 });
      await setLang(page, lang);
      await setTheme(page, theme);
      await loginAs(page, "admin");

      const admin = await prisma.user.findUniqueOrThrow({ where: { email: credentialsFor("admin").email } });
      const resident = await prisma.user.findUniqueOrThrow({ where: { email: credentialsFor("resident").email } });
      const name = `Confirm test ${lang} ${theme} ${width} ${Date.now()}`;
      const project = await prisma.project.create({
        data: {
          companyId: admin.companyId, name, registrationCode: generateRegistrationCode(),
          assignments: { create: { userId: resident.id, role: "RESIDENT" } },
        },
      });
      const assigned = () => prisma.projectAssignment.count({ where: { projectId: project.id } });
      try {
        await page.goto(`/app/projects/${project.id}/equipo`);
        await page.waitForLoadState("networkidle");
        const remove = page.getByRole("button", { name: t.project.remove, exact: true });
        await remove.click();
        const dialog = page.getByRole("dialog", { name: t.project.removeTitle.replace("{name}", resident.name) });
        await expect(dialog).toBeVisible();
        await expect(dialog).toContainText(resident.name);
        await expect(dialog).toContainText(t.project.resident);
        expect(await assigned()).toBe(1);
        await page.screenshot({ animations: "disabled", path: `e2e/artifacts/r-04/remove-${lang}-${theme}-${width}.png` });
        await assertNoHorizontalOverflow(page, "remove dialog");

        // Cancel and Escape both keep the member.
        await dialog.getByRole("button", { name: t.dash.cancel }).click();
        await expect(dialog).toBeHidden();
        await remove.click();
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
        expect(await assigned()).toBe(1);

        await remove.click();
        await dialog.getByRole("button", { name: t.project.remove, exact: true }).click();
        await expect(remove).toHaveCount(0);
        expect(await assigned()).toBe(0);

        // Archiving from the header's more-actions menu.
        await page.getByRole("button", { name: t.project.moreActions }).click();
        await page.getByRole("button", { name: t.dash.archive, exact: true }).click();
        const archive = page.getByRole("dialog", { name: t.dash.archiveTitle.replace("{name}", name) });
        await expect(archive).toBeVisible();
        await page.screenshot({ animations: "disabled", path: `e2e/artifacts/r-04/archive-${lang}-${theme}-${width}.png` });
        await page.keyboard.press("Escape");
        await expect(archive).toBeHidden();
        expect((await prisma.project.findUniqueOrThrow({ where: { id: project.id } })).archivedAt).toBeNull();

        // And from the obras list.
        await page.goto("/app/obras");
        await page.waitForLoadState("networkidle");
        const card = page.locator(".project-card").filter({ hasText: name });
        // Archivar lives in the card's Más acciones menu.
        // A dev server now and then leaves a freshly loaded page unhydrated, so
        // nothing on it answers; load it again until the menu does.
        await expect(async () => {
          await page.goto("/app/obras");
          await page.waitForLoadState("networkidle");
          await card.getByRole("button", { name: t.project.moreActions, exact: true }).click({ timeout: 2000 });
          await card.getByRole("button", { name: t.dash.archive, exact: true }).click({ timeout: 2000 });
          await expect(archive).toBeVisible({ timeout: 2000 });
        }).toPass();
        expect((await prisma.project.findUniqueOrThrow({ where: { id: project.id } })).archivedAt).toBeNull();
        await archive.getByRole("button", { name: t.dash.archive, exact: true }).click();
        await expect(card).toHaveCount(0);
        expect((await prisma.project.findUniqueOrThrow({ where: { id: project.id } })).archivedAt).not.toBeNull();

        // Archiving a collaborator asks with their name and role (not confirmed here).
        await page.goto("/app/admin");
        await page.waitForLoadState("networkidle");
        // The directory lists supervisors before residents, so the first
        // Archivar button is not this resident once a supervisor exists.
        const residentCard = page.locator(".member-card").filter({ hasText: resident.name });
        await residentCard.getByRole("button", { name: t.admin.archiveMember, exact: true }).click();
        const member = page.getByRole("dialog", { name: t.admin.archiveTitle.replace("{name}", resident.name) });
        await expect(member).toContainText(resident.name);
        await expect(member).toContainText(t.admin.roles.RESIDENT);
        await member.getByRole("button", { name: t.dash.cancel }).click();
        await expect(member).toBeHidden();
        expect((await prisma.user.findUniqueOrThrow({ where: { id: resident.id } })).disabledAt).toBeNull();
      } finally {
        await prisma.projectAssignment.deleteMany({ where: { projectId: project.id } });
        await prisma.notification.deleteMany({ where: { projectId: project.id } });
        await prisma.project.delete({ where: { id: project.id } });
      }
    });
  }
}
