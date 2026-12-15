import { PrismaClient } from "@prisma/client";
import { projectTabHref } from "../src/lib/project/tabs";
import { generateRegistrationCode } from "../src/lib/project/registration-code";
import { dictionaries } from "../src/i18n/dictionaries";
import { credentialsFor, loginAs } from "./helpers/auth";
import { test, expect } from "./helpers/guards";
import { setLang, setTheme } from "./helpers/prefs";
import { assertLocalDatabase } from "./setup/carga-load";

const prisma = new PrismaClient();
test.afterAll(() => prisma.$disconnect());

for (const lang of ["es", "en"] as const) {
  for (const theme of ["dark", "light"] as const) {
    test(`orphaned reports fail on read and offer a retry (${lang}, ${theme})`, async ({ page, baseURL }, info) => {
      expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
      assertLocalDatabase();
      const t = dictionaries[lang];
      const width = info.project.name === "phone" ? 390 : 1440;
      await page.setViewportSize({ width, height: 900 });
      await setLang(page, lang);
      await setTheme(page, theme);
      await loginAs(page, "admin");

      const admin = await prisma.user.findUniqueOrThrow({ where: { email: credentialsFor("admin").email } });
      const project = await prisma.project.create({
        data: { companyId: admin.companyId, name: "Informe lifecycle test", registrationCode: generateRegistrationCode() },
      });
      try {
        const path = projectTabHref(project.id, "informes");
        const common = { projectId: project.id, requestedById: admin.id, archetype: "OWNER" as const, contentMd: "", model: "e2e" };
        const startedAt = new Date(Date.now() - 6 * 60_000);
        const orphan = await prisma.informe.create({
          data: { ...common, brief: "Orphaned report", status: "PENDING", startedAt },
        });
        await prisma.informe.create({ data: { ...common, brief: "Running report", status: "PENDING", startedAt: new Date() } });
        await prisma.informe.create({ data: { ...common, brief: "Queued report", status: "QUEUED" } });
        const ready = await prisma.informe.create({
          data: { ...common, brief: "Completed report", status: "READY", contentMd: "# Completed" },
        });

        await page.goto(path);
        const row = (brief: string) => page.locator(".cr-row").filter({ hasText: brief });
        const failed = row(orphan.brief);
        await expect(failed.getByText(t.informes.statusFailed, { exact: true })).toBeVisible();
        await expect(failed.getByText(t.serverErrors.informeTimedOut, { exact: false })).toBeVisible();
        const retry = failed.getByRole("button", { name: t.informes.retry });
        await expect(retry).toBeEnabled();
        await expect(row("Running report").getByText(/· \d+:\d\d$/)).toContainText(t.informes.statusGenerating);
        await expect(row("Queued report").getByText(t.informes.statusQueued, { exact: true })).toBeVisible();
        const download = row(ready.brief).getByRole("link", { name: t.informes.downloadPdf });
        await expect(download).toHaveAttribute("href", `/api/informes/${ready.id}/pdf`);
        await expect(download).toHaveAttribute("download", "");
        await failed.scrollIntoViewIfNeeded();
        await page.screenshot({ animations: "disabled", path: `e2e/artifacts/r-02/history-${lang}-${theme}-${width}.png` });

        // The demo admin has no signing credentials, so posting the retry
        // reaches the real server action without calling the AI provider.
        if (!admin.signatureKey) {
          await retry.click();
          const alert = failed.getByRole("alert");
          await expect(alert).toBeVisible();
          expect([t.informes.missingFirma + " " + t.informes.goToSettings, t.serverErrors.informeNotConfigured]).toContain((await alert.innerText()).trim());
        }
        await page.reload();
        await expect(failed.getByText(t.informes.statusFailed, { exact: true })).toBeVisible();
        expect(await prisma.informe.findUnique({ where: { id: orphan.id } })).toMatchObject({
          status: "FAILED", finishedAt: expect.any(Date), errorMessage: "informeTimedOut",
        });
        expect(await prisma.notification.findMany({
          where: { projectId: project.id, userId: admin.id, eventKey: "informe.failed" },
        // Stored in Spanish with its key; the inbox renders it in the reader's language.
        })).toMatchObject([{ title: dictionaries.es.informes.notifyFailed, messageKey: "informe.failed", link: path }]);
      } finally {
        await prisma.notification.deleteMany({ where: { projectId: project.id } });
        await prisma.informe.deleteMany({ where: { projectId: project.id } });
        await prisma.project.delete({ where: { id: project.id } });
      }
    });
  }
}
