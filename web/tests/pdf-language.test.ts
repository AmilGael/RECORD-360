import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";
import { prisma } from "@/lib/db";
import { appendRegistro } from "@/lib/registro/append";
import { verifyChain } from "@/lib/registro/hash";
import { toStored } from "@/lib/registro/map";
import { computeSignatureSeal } from "@/lib/signatures/seal";
import { generateRegistrationCode } from "@/lib/project/registration-code";
import { formatDate, formatRecordTime } from "@/lib/format/datetime";
import { zonedDate } from "@/lib/time/zone";
import { dictionaries, type Lang } from "@/i18n/dictionaries";
import { SEAL_WARNING_HEADER } from "@/lib/report/params";
import { pdfPages, pdfText } from "./helpers/pdf-text";

// R-22 (owner decision 3B): every PDF speaks the requesting user's language and
// shows Santo Domingo time. Text people wrote stays as written, and nothing
// stored changes.

const authMock = vi.hoisted(() => vi.fn());
const langMock = vi.hoisted(() => ({ value: "es" }));
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "r360_lang" ? { value: langMock.value } : undefined) }),
}));
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
vi.mock("@/lib/storage", () => ({ storage: { put: vi.fn(), get: vi.fn(async () => Readable.from([PNG_1PX])) } }));

import { GET as partidaReport } from "@/app/api/partidas/[id]/report/route";
import { GET as projectReport } from "@/app/api/projects/[id]/report/route";
import { GET as segmentReport } from "@/app/api/segments/[id]/report/route";
import { GET as informePdf } from "@/app/api/informes/[id]/pdf/route";

let companyId = "", userId = "", projectId = "", segmentId = "", partidaId = "", informeId = "";
let registroAt: Date;
// 02:30 UTC is still the evening of the day before in Santo Domingo.
const SIGNED_AT = new Date("2026-01-15T02:30:00Z");
const TEXT = "Año nuevo: señalización del baño, ¿quién revisó? 90° ½";
const AUTHOR = "Ana Pérez Núñez";
const STATEMENT = "Doy fe: según Peña";
let seal = "";

beforeAll(async () => {
  const s = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  companyId = (await prisma.company.create({ data: { name: "Constructora Peña & Muñoz", sealKey: "seal.png" } })).id;
  userId = (await prisma.user.create({
    data: { email: `pdf-${s}@x.do`, name: AUTHOR, role: "MANAGER", companyId, passwordHash: "x", signatureKey: "firma.png" },
  })).id;
  projectId = (await prisma.project.create({ data: { companyId, name: "Torre Bávaro", registrationCode: generateRegistrationCode() } })).id;
  segmentId = (await prisma.segment.create({ data: { projectId, name: "Salón" } })).id;
  partidaId = (await prisma.partida.create({ data: { projectId, segmentId, name: "Muros del baño", progressPct: 40 } })).id;
  const locationId = (await prisma.location.create({ data: { projectId, label: "Piso 3, ala añeja" } })).id;
  const registro = await appendRegistro({
    partidaId, authorId: userId, text: TEXT, category: "PROCESOS", progressPct: null,
    gpsLat: 18.47, gpsLng: -69.9, locationId,
    attachments: [{ fileType: "IMAGE", url: "/api/media/a.png", sha256: "a".repeat(64) }],
  });
  registroAt = registro.serverCreatedAt;
  const signatureInput = {
    partidaId, signerId: userId, signerName: AUTHOR, signerRole: "MANAGER",
    statement: STATEMENT, chainHead: registro.hash, signedAt: SIGNED_AT,
  } as const;
  seal = computeSignatureSeal(signatureInput);
  await prisma.signature.create({ data: { companyId, ...signatureInput, seal } });
  const cr = await prisma.changeRequest.create({
    data: { projectId, code: "SC-1", title: "Refuerzo de cimentación", authorId: userId, status: "INTEGRATED", createdAt: SIGNED_AT, resolutionNote: "Aprobado según diseño" },
  });
  await prisma.changeRequestSegment.create({ data: { changeRequestId: cr.id, segmentId } });
  informeId = (await prisma.informe.create({
    data: {
      projectId, requestedById: userId, brief: "Mensual", archetype: "OWNER", model: "m",
      contentMd: "# Resumen Ejecutivo\nAvance constante.\n– Señalización pendiente: año próximo.", periodFrom: new Date("2026-01-01T04:00:00Z"),
    },
  })).id;
});

afterAll(async () => {
  await prisma.informe.deleteMany({ where: { projectId } });
  await prisma.signature.deleteMany({ where: { companyId } });
  await prisma.attachment.deleteMany({ where: { registro: { partidaId } } });
  await prisma.registro.deleteMany({ where: { partidaId } });
  await prisma.location.deleteMany({ where: { projectId } });
  await prisma.changeRequest.deleteMany({ where: { projectId } });
  await prisma.partida.deleteMany({ where: { projectId } });
  await prisma.segment.deleteMany({ where: { projectId } });
  await prisma.project.delete({ where: { id: projectId } });
  await prisma.user.delete({ where: { id: userId } });
  await prisma.company.delete({ where: { id: companyId } });
  await prisma.$disconnect();
});

beforeEach(() => authMock.mockResolvedValue({ user: { id: userId, companyId, role: "MANAGER", name: AUTHOR } }));

type Route = typeof partidaReport;
async function get(route: Route, id: string, lang: Lang, query = "") {
  langMock.value = lang;
  const res = await route(new Request(`http://test/x${query}`), { params: Promise.resolve({ id }) });
  expect(res.status).toBe(200);
  return {
    text: await pdfText(Buffer.from(await res.arrayBuffer())),
    filename: /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition")!)![1],
  };
}

/** Intl uses narrow and no-break spaces; the PDF prints plain ones. */
const plain = (s: string) => s.replace(/\p{Zs}/gu, " ");
const time = (d: Date, lang: Lang) => plain(formatRecordTime(d, lang));
const today = () => zonedDate(new Date());

const EXPECTED = {
  es: {
    partida: ["Obra: Torre Bávaro", "Partida: Muros del baño", "Código de Registro:", "Avance: 40%", "Generado:", "por Ana Pérez Núñez",
      "Integridad: Cadena íntegra", "Registros: 1", "Procesos", "Ubicación: Piso 3, ala añeja", "1 adjunto", "Firmas", "Gerente", "SELLO", "Estado del Cuaderno:", "Página 1 / 1"],
    project: ["Obra: Torre Bávaro", "Obra completa", "Partidas", "Registros (1)", "Procesos", "1 adjunto", "Solicitudes de cambio", "Integrada", "Página 1 / 1"],
    informe: ["Informe de obra", "Período:", "hoy", "Audiencia: Propietario", "Solicitado por: Ana Pérez Núñez", "Página 1 / 1"],
    never: ["Generated", "Page 1", "Log state", "Requested by", "UTC", "PROCESOS", "INTEGRATED", "MANAGER"],
  },
  en: {
    partida: ["Site: Torre Bávaro", "Work item: Muros del baño", "Registration code:", "Progress: 40%", "Generated:", "by Ana Pérez Núñez",
      "Integrity: Chain intact", "Entries: 1", "Processes", "Location: Piso 3, ala añeja", "1 attachment", "Signatures", "Manager", "SEAL", "Log state:", "Page 1 / 1"],
    project: ["Site: Torre Bávaro", "Entire site", "Work items", "Entries (1)", "Processes", "1 attachment", "Change requests", "Integrated", "Page 1 / 1"],
    informe: ["Site report", "Period:", "today", "Audience: Owner", "Requested by: Ana Pérez Núñez", "Page 1 / 1"],
    never: ["Generado", "Página", "Cuaderno", "Solicitado por", "Código", "Firmas", "UTC", "PROCESOS", "INTEGRATED", "MANAGER"],
  },
} as const;

describe.each(["es", "en"] as Lang[])("PDFs in %s", (lang) => {
  const want = EXPECTED[lang];
  const category = dictionaries[lang].composer.categories.PROCESOS;

  function check(text: string, labels: readonly string[]) {
    for (const label of labels) expect(text, label).toContain(label);
    for (const label of want.never) expect(text, label).not.toContain(label);
  }

  it("partida report: labels, Santo Domingo times and the writer's own words", async () => {
    const { text, filename } = await get(partidaReport, partidaId, lang);
    check(text, want.partida);
    expect(text).toContain(plain(category));
    expect(text).toContain(TEXT);
    expect(text).toContain(STATEMENT);
    expect(text).toContain("Constructora Peña & Muñoz");
    expect(text).toContain(time(registroAt, lang));
    expect(text).toContain(time(SIGNED_AT, lang));
    expect(text).toMatch(lang === "es" ? /14 ene 2026, 10:30/ : /Jan 14, 2026, 10:30 PM/);
    expect(filename).toBe(`Torre-Bavaro-Muros-del-bano-${today()}.pdf`);
  });

  it("partida report over a period says the chain check needs the full report", async () => {
    const { text } = await get(partidaReport, partidaId, lang, "?from=2026-01-01&to=2030-01-01");
    expect(text).toContain(lang === "es" ? "rango parcial" : "partial range");
  });

  it("obra and bloque reports", async () => {
    const obra = await get(projectReport, projectId, lang, "?from=2026-01-01");
    check(obra.text, want.project);
    expect(obra.text).toContain(TEXT);
    for (const written of ["Constructora Peña & Muñoz", AUTHOR, "Muros del baño (Salón)", "Piso 3, ala añeja",
      "Refuerzo de cimentación", "Aprobado según diseño"]) {
      expect(obra.text, written).toContain(written);
    }
    expect(obra.text).toContain(time(registroAt, lang));
    expect(obra.text).toContain(plain(formatDate(SIGNED_AT, lang))); // change request date, in Santo Domingo
    expect(obra.text).toContain(lang === "es" ? "Período: 1 ene 2026 - hoy" : "Period: Jan 1, 2026 - today");
    expect(obra.filename).toBe(`Torre-Bavaro-${lang === "es" ? "reporte" : "report"}-${today()}.pdf`);

    const bloque = await get(segmentReport, segmentId, lang);
    expect(bloque.text).toContain(lang === "es" ? "Bloque: Salón" : "Block: Salón");
    expect(bloque.text).toContain(TEXT);
    expect(bloque.filename).toBe(`${lang === "es" ? "Bloque-Salon-reporte" : "Block-Salon-report"}-${today()}.pdf`);
  });

  it("stored AI report: labels follow the reader, the stored text does not change", async () => {
    const { text, filename } = await get(informePdf, informeId, lang);
    check(text, want.informe);
    expect(text).toContain("Resumen Ejecutivo");
    expect(text).toContain("Avance constante.");
    expect(text).toContain("• Señalización pendiente: año próximo.");
    expect(text).toContain(AUTHOR);
    const created = (await prisma.informe.findUniqueOrThrow({ where: { id: informeId } })).createdAt;
    expect(filename).toBe(`Torre-Bavaro-${lang === "es" ? "informe" : "report"}-${zonedDate(created)}.pdf`);
  });
});

describe("partida report page numbers", () => {
  it("numbers the page it is on instead of adding a blank one", async () => {
    langMock.value = "es";
    const res = await partidaReport(new Request("http://test/x"), { params: Promise.resolve({ id: partidaId }) });
    const pages = await pdfPages(Buffer.from(await res.arrayBuffer()));
    expect(pages).toHaveLength(1);
    expect(pages[0]).toContain("Página 1 / 1");
  });
});

describe("generating PDFs changes nothing stored", () => {
  it("keeps every registro hash, the chain and the signature seal", async () => {
    const rows = () => prisma.registro.findMany({
      where: { partidaId }, orderBy: [{ serverCreatedAt: "asc" }, { id: "asc" }], include: { attachments: true, location: true },
    });
    const before = await rows();
    const informeBefore = await prisma.informe.findUniqueOrThrow({ where: { id: informeId } });
    for (const lang of ["en", "es"] as Lang[]) {
      await get(partidaReport, partidaId, lang);
      await get(projectReport, projectId, lang);
      await get(segmentReport, segmentId, lang);
      await get(informePdf, informeId, lang);
    }
    const after = await rows();
    expect(after).toEqual(before);
    expect(await prisma.informe.findUniqueOrThrow({ where: { id: informeId } })).toEqual(informeBefore);
    expect(verifyChain(after.map(toStored)).ok).toBe(true);
    const s = await prisma.signature.findFirstOrThrow({ where: { partidaId } });
    expect(s.seal).toBe(seal);
    expect(computeSignatureSeal(s)).toBe(seal);
  });
});

describe("a missing company seal", () => {
  it("answers in the viewer's language", async () => {
    await prisma.company.update({ where: { id: companyId }, data: { sealKey: null } });
    try {
      for (const lang of ["es", "en"] as const) {
        langMock.value = lang;
        const res = await projectReport(new Request("http://test/x"), { params: Promise.resolve({ id: projectId }) });
        const notice = dictionaries[lang].informes.noSealNotice;
        expect(res.status).toBe(409);
        expect(await res.text()).toBe(notice);
        const header = res.headers.get(SEAL_WARNING_HEADER);
        expect(header).toMatch(/^[\x20-\x7e]+$/);
        expect(header).toContain(lang === "es" ? "ningun PDF" : "No PDF");
      }
    } finally {
      await prisma.company.update({ where: { id: companyId }, data: { sealKey: "seal.png" } });
    }
  });
});
