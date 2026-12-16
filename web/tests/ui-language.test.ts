import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { dictionaries, type Lang } from "@/i18n/dictionaries";
import { RecordCard } from "@/components/record-card";
import { PartidaPanelView, type PanelCopy } from "@/components/partida-panel";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) =>
    createElement("a", { href, ...rest }, children),
}));

const src = path.resolve(__dirname, "../src");
const read = (file: string) => readFileSync(path.join(src, file), "utf8");

const registro = {
  id: "r1", category: "MATERIALES", text: "x", hash: "a".repeat(64), serverCreatedAt: new Date("2026-10-01T12:00:00Z"),
  gpsLat: null, gpsLng: null, attachments: [], location: null, idempotencyKey: null,
};

describe("R-22 category enums show as localized labels", () => {
  it.each(["es", "en"] as Lang[])("on the entry card (%s)", (lang) => {
    const t = dictionaries[lang];
    const html = renderToStaticMarkup(createElement(RecordCard, {
      r: registro as never, lang, t: { ...t.record, categories: t.composer.categories, media: { close: t.sheet.close, prev: t.pager.newer, next: t.pager.older, open: t.ui.openOriginal, download: t.ui.lightboxDownload, zoomIn: t.ui.lightboxZoomIn, zoomOut: t.ui.lightboxZoomOut } },
    }));
    expect(html).toContain(t.composer.categories.MATERIALES);
    expect(html).not.toContain("MATERIALES");
  });

  it.each(["es", "en"] as Lang[])("in the work item panel (%s)", (lang) => {
    const t = dictionaries[lang];
    const html = renderToStaticMarkup(createElement(PartidaPanelView, {
      shell: { id: "p1", name: "N", progressPct: 0, completedAt: null, tags: [], dueDate: null, segmentName: null, segmentClosedAt: null },
      preview: {
        id: "p1", name: "N", projectId: "o1", segment: null, progressPct: 0, completedAt: null,
        registroCount: 1, openRequestCount: 0, canEdit: false, tags: [],
        registros: [{ id: "r1", category: "MATERIALES", text: "x", locationLabel: null, serverCreatedAt: "2026-10-01T12:00:00Z", authorName: null, firstImageUrl: null }],
        signatures: [],
      } as never,
      canEdit: false, lang, t: { categories: t.composer.categories } as unknown as PanelCopy,
      formError: null, busy: false, offline: false, segments: [],
      onProgress() {}, onConclude() {}, onReopen() {}, onRename() {}, onMove() {}, onTags() {}, onDueDate() {},
    }));
    expect(html).toContain(t.composer.categories.MATERIALES);
    expect(html).not.toContain("MATERIALES");
  });
});

describe("R-22 the app screens carry no hardcoded Spanish", () => {
  const loadingFiles = (readdirSync(path.join(src, "app/app"), { recursive: true }) as string[])
    .filter((f) => f.endsWith("loading.tsx"))
    .map((f) => path.join("app/app", f));

  it("has no fixed label on any loading screen", () => {
    expect(loadingFiles.length).toBeGreaterThan(5);
    for (const file of loadingFiles) expect(read(file), file).not.toContain("Cargando");
    expect(dictionaries.es.common.loading).toBe("Cargando");
    expect(dictionaries.en.common.loading).toBe("Loading");
  });

  it("sends the team screen invite copy through the dictionaries", () => {
    const page = read("app/app/admin/page.tsx");
    expect(page).not.toContain("Invitación enviada");
    expect(page).not.toContain("Reenviar invitación");
    expect(page).not.toContain("maria@empresa.com");
    expect(dictionaries.en.admin.resendInvite).toBe("Resend invite");
  });

  it("sends the access request screen through the dictionaries", () => {
    const page = read("app/app/operator/access-requests/page.tsx");
    for (const literal of ["OPERADOR", "Solicitudes de acceso", "pendientes<", "No hay solicitudes", ">Aprobar<", ">Rechazar<", "Historial", "Reenviar enlace"]) {
      expect(page, literal).not.toContain(literal);
    }
    expect(page, "no em dash in UI copy").not.toContain("—");
    expect(dictionaries.en.operator.title).toBe("Access requests");
    expect(dictionaries.en.operator.status.APPROVED).toBe("Approved");
    expect(dictionaries.es.operator.status.REJECTED).toBe("Rechazada");
  });

  it("names the media groups instead of printing the file type enum", () => {
    expect(read("components/bloque-spaces-panel.tsx")).not.toContain('<div className="media-group-head">{kind}</div>');
    expect(dictionaries.es.project.mediaKinds).toEqual({ IMAGE: "Imágenes", VIDEO: "Videos", AUDIO: "Audios", PDF: "PDF", SPREADSHEET: "Hojas de cálculo" });
    expect(dictionaries.en.project.mediaKinds).toEqual({ IMAGE: "Images", VIDEO: "Videos", AUDIO: "Audio", PDF: "PDF", SPREADSHEET: "Spreadsheets" });
  });
});
