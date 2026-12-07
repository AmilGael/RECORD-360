import { mkdirSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { dictionaries } from "../src/i18n/dictionaries";
import { zonedDate } from "../src/lib/time/zone";
import { pdfText } from "../tests/helpers/pdf-text";
import { test, expect } from "./helpers/guards";
import { createOwnCompany } from "./helpers/own-company";
import { setLang } from "./helpers/prefs";
import { assertLocalDatabase } from "./setup/carga-load";

// R-22 (owner decision 3B): the PDF a signed-in person downloads is in the
// language their browser is set to, with Santo Domingo time and the accents of
// what people wrote.

const prisma = new PrismaClient();
test.afterAll(() => prisma.$disconnect());

const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

for (const lang of ["es", "en"] as const) {
  test(`downloaded PDFs follow the app language (${lang})`, async ({ page, baseURL }) => {
    expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
    assertLocalDatabase();
    const t = dictionaries[lang];
    const stamp = `pdf-${lang}-${Date.now()}-${test.info().project.name}`;
    const own = await createOwnCompany(prisma, stamp);
    const seal = path.join(process.cwd(), ".uploads", `${stamp}.png`);
    mkdirSync(path.dirname(seal), { recursive: true });
    await writeFile(seal, PNG_1PX);
    try {
      await prisma.company.update({ where: { id: own.company.id }, data: { sealKey: `${stamp}.png` } });
      const segment = await prisma.segment.create({ data: { projectId: own.project.id, name: "Salón" } });
      const partida = await prisma.partida.create({
        data: { projectId: own.project.id, segmentId: segment.id, name: "Muros del baño" },
      });
      const informe = await prisma.informe.create({
        data: {
          projectId: own.project.id, requestedById: own.user.id, brief: "x", archetype: "OWNER", model: "e2e",
          contentMd: "# Resumen Ejecutivo\nSeñalización del año: sin novedad.",
        },
      });
      await setLang(page, lang);
      await own.login(page, lang);

      const today = zonedDate(new Date());
      const cases = [
        { url: `/api/partidas/${partida.id}/report`, file: `-Muros-del-bano-${today}.pdf`, says: `${t.pdf.partida}: Muros del baño` },
        { url: `/api/projects/${own.project.id}/report`, file: `-${t.pdf.fileReport}-${today}.pdf`, says: t.pdf.wholeSite },
        { url: `/api/segments/${segment.id}/report`, file: `-${t.pdf.fileReport}-${today}.pdf`, says: `${t.pdf.block}: Salón` },
        { url: `/api/informes/${informe.id}/pdf`, file: `-${t.pdf.fileInforme}-${today}.pdf`, says: "Señalización del año: sin novedad." },
      ];
      for (const c of cases) {
        // page.request carries the browser's session and language cookies.
        const res = await page.request.get(c.url);
        expect(res.status(), c.url).toBe(200);
        expect(res.headers()["content-disposition"]).toContain(c.file);
        const text = await pdfText(await res.body());
        expect(text).toContain(c.says);
        expect(text).toContain(`${t.pdf.page} 1 / 1`);
        expect(text).not.toContain("UTC");
        const dir = path.join("e2e", "artifacts", "r-22");
        mkdirSync(dir, { recursive: true });
        await writeFile(path.join(dir, `${c.url.split("/")[2]}-${lang}.pdf`), await res.body());
      }
    } finally {
      await rm(seal, { force: true });
      await own.remove();
    }
  });
}
