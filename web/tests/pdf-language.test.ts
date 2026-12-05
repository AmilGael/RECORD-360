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
const TEXT = "Vaciado completado en la losa";
let seal = "";

beforeAll(async () => {
  const s = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  companyId = (await prisma.company.create({ data: { name: "Constructora Idioma", sealKey: "seal.png" } })).id;
  userId = (await prisma.user.create({
    data: { email: `pdf-${s}@x.do`, name: "Ana Perez", role: "MANAGER", companyId, passwordHash: "x", signatureKey: "firma.png" },
  })).id;
  projectId = (await prisma.project.create({ data: { companyId, name: "Torre Bavaro", registrationCode: generateRegistrationCode() } })).id;
  segmentId = (await prisma.segment.create({ data: { projectId, name: "Sala" } })).id;
  partidaId = (await prisma.partida.create({ data: { projectId, segmentId, name: "Muros", progressPct: 40 } })).id;
  const locationId = (await prisma.location.create({ data: { projectId, label: "Piso 3" } })).id;
  const registro = await appendRegistro({
    partidaId, authorId: userId, text: TEXT, category: "PROCESOS", progressPct: null,
    gpsLat: 18.47, gpsLng: -69.9, locationId,
    attachments: [{ fileType: "IMAGE", url: "/api/media/a.png", sha256: "a".repeat(64) }],
  });
  registroAt = registro.serverCreatedAt;
  const signatureInput = {
    partidaId, signerId: userId, signerName: "Ana Perez", signerRole: "MANAGER",
    statement: "Doy fe", chainHead: registro.hash, signedAt: SIGNED_AT,
  } as const;
  seal = computeSignatureSeal(signatureInput);
  await prisma.signature.create({ data: { companyId, ...signatureInput, seal } });
  const cr = await prisma.changeRequest.create({
    data: { projectId, code: "SC-1", title: "Refuerzo extra", authorId: userId, status: "INTEGRATED", createdAt: SIGNED_AT, resolutionNote: "Aprobado" },
  });
  await prisma.changeRequestSegment.create({ data: { changeRequestId: cr.id, segmentId } });
  informeId = (await prisma.informe.create({
    data: {
      projectId, requestedById: userId, brief: "Mensual", archetype: "OWNER", model: "m",
      contentMd: "# Resumen Ejecutivo\nAvance constante.", periodFrom: new Date("2026-01-01T04:00:00Z"),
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

beforeEach(() => authMock.mockResolvedValue({ user: { id: userId, companyId, role: "MANAGER", name: "Ana Perez" } }));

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

/** PDFs carry no accents (see sanitizePdfText), and Intl uses thin spaces. */
const plain = (s: string) => s.normalize("NFKD").replace(/[^\x00-\x7F·]/g, "");
const time = (d: Date, lang: Lang) => plain(formatRecordTime(d, lang));
const today = () => zonedDate(new Date());

const EXPECTED = {
  es: {
    partida: ["Obra: Torre Bavaro", "Partida: Muros", "Codigo de Registro:", "Avance: 40%", "Generado:", "por Ana Perez",
      "Integridad: Cadena integra", "Registros: 1", "Procesos", "Ubicacion: Piso 3", "1 adjunto", "Firmas", "Gerente", "SELLO", "Estado del Cuaderno:", "Pagina 1 / 1"],
    project: ["Obra: Torre Bavaro", "Obra completa", "Partidas", "Registros (1)", "Procesos", "1 adjunto", "Solicitudes de cambio", "Integrada", "Pagina 1 / 1"],
    informe: ["Informe de obra", "Periodo:", "hoy", "Audiencia: Propietario", "Solicitado por: Ana Perez", "Pagina 1 / 1"],
    never: ["Generated", "Page 1", "Log state", "Requested by", "UTC", "PROCESOS", "INTEGRATED", "MANAGER"],
  },
  en: {
    partida: ["Site: Torre Bavaro", "Work item: Muros", "Registration code:", "Progress: 40%", "Generated:", "by Ana Perez",
      "Integrity: Chain intact", "Entries: 1", "Processes", "Location: Piso 3", "1 attachment", "Signatures", "Manager", "SEAL", "Log state:", "Page 1 / 1"],
    project: ["Site: Torre Bavaro", "Entire site", "Work items", "Entries (1)", "Processes", "1 attachment", "Change requests", "Integrated", "Page 1 / 1"],
    informe: ["Site report", "Period:", "today", "Audience: Owner", "Requested by: Ana Perez", "Page 1 / 1"],
    never: ["Generado", "Pagina", "Cuaderno", "Solicitado por", "Codigo", "Firmas", "UTC", "PROCESOS", "INTEGRATED", "MANAGER"],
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
    expect(text).toContain("Doy fe");
    expect(text).toContain(time(registroAt, lang));
    expect(text).toContain(time(SIGNED_AT, lang));
    expect(text).toMatch(lang === "es" ? /14 ene 2026, 10:30/ : /Jan 14, 2026, 10:30 PM/);
    expect(filename).toBe(`Torre-Bavaro-Muros-${today()}.pdf`);
  });

  it("partida report over a period says the chain check needs the full report", async () => {
    const { text } = await get(partidaReport, partidaId, lang, "?from=2026-01-01&to=2030-01-01");
    expect(text).toContain(lang === "es" ? "rango parcial" : "partial range");
  });

  it("obra and bloque reports", async () => {
    const obra = await get(projectReport, projectId, lang, "?from=2026-01-01");
    check(obra.text, want.project);
    expect(obra.text).toContain(TEXT);
    expect(obra.text).toContain(time(registroAt, lang));
    expect(obra.text).toContain(plain(formatDate(SIGNED_AT, lang))); // change request date, in Santo Domingo
    expect(obra.text).toContain(lang === "es" ? "Periodo: 1 ene 2026 - hoy" : "Period: Jan 1, 2026 - today");
    expect(obra.filename).toBe(`Torre-Bavaro-${lang === "es" ? "reporte" : "report"}-${today()}.pdf`);

    const bloque = await get(segmentReport, segmentId, lang);
    expect(bloque.text).toContain(lang === "es" ? "Bloque: Sala" : "Block: Sala");
    expect(bloque.filename).toBe(`${lang === "es" ? "Bloque-Sala-reporte" : "Block-Sala-report"}-${today()}.pdf`);
  });

  it("stored AI report: labels follow the reader, the stored text does not change", async () => {
    const { text, filename } = await get(informePdf, informeId, lang);
    check(text, want.informe);
    expect(text).toContain("Resumen Ejecutivo");
    expect(text).toContain("Avance constante.");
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
    expect(pages[0]).toContain("Pagina 1 / 1");
  });
});

describe("generating PDFs changes nothing stored", () => {
  it("keeps every registro hash, the chain and the signature seal", async () => {
    const rows = () => prisma.registro.findMany({
      where: { partidaId }, orderBy: [{ serverCreatedAt: "asc" }, { id: "asc" }], include: { attachments: true, location: true },
    });
    const before = await rows();
    for (const lang of ["en", "es"] as Lang[]) {
      await get(partidaReport, partidaId, lang);
      await get(projectReport, projectId, lang);
    }
    const after = await rows();
    expect(after).toEqual(before);
    expect(verifyChain(after.map(toStored)).ok).toBe(true);
    const s = await prisma.signature.findFirstOrThrow({ where: { partidaId } });
    expect(s.seal).toBe(seal);
    expect(computeSignatureSeal(s)).toBe(seal);
  });
});
