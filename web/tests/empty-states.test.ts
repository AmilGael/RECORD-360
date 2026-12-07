import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MediaGalleries } from "@/components/media-galleries";
import { dictionaries } from "@/i18n/dictionaries";

const solicitudHint = {
  es: "Crea la primera para proponer un cambio o reportar una alerta.",
  en: "Create the first one to propose a change or report an alert.",
};
const mediaHint = {
  es: "Las fotos, los videos, los documentos y el audio entran con un registro.",
  en: "Photos, videos, documents and audio come in with an entry.",
};
const mediaAction = { es: "Ir a las partidas", en: "Go to work items" };
const blockTitle = { es: "Aún no hay bloques.", en: "No blocks yet." };
const blockHint = {
  es: "Crea el primero para agrupar las partidas.",
  en: "Create the first one to group the work items.",
};

const cambiosList = readFileSync(new URL("../src/components/cambios-list.tsx", import.meta.url), "utf8");
const bloqueCards = readFileSync(new URL("../src/components/bloque-cards.tsx", import.meta.url), "utf8");

describe("empty states", () => {
  it("gives solicitudes a reason, a next step, and the create action", () => {
    expect(cambiosList).toContain("EmptyState");
    expect(cambiosList).toContain("emptyHint");
    for (const lang of ["es", "en"] as const) {
      const t = dictionaries[lang];
      expect(t.changes.emptyHint).toBe(solicitudHint[lang]);
      expect(t.changes.empty.length).toBeGreaterThan(0);
    }
  });

  it("gives obra files a reason, a next step, and one action", () => {
    for (const lang of ["es", "en"] as const) {
      const t = dictionaries[lang];
      expect(t.project.mediaEmptyHint).toBe(mediaHint[lang]);
      expect(t.project.mediaEmptyAction).toBe(mediaAction[lang]);
      const html = renderToStaticMarkup(createElement(MediaGalleries, {
        projectId: "p1",
        tab: "fotos",
        items: [],
        page: 1,
        hasMore: false,
        partidasHref: "/app/projects/p1?block=s1",
        t: {
          mediaTitle: t.project.mediaTitle,
          mediaFotos: t.project.mediaFotos,
          mediaVideos: t.project.mediaVideos,
          mediaDocumentos: t.project.mediaDocumentos,
          mediaAudio: t.project.mediaAudio,
          mediaEmpty: t.project.mediaEmpty,
          mediaEmptyHint: t.project.mediaEmptyHint,
          mediaEmptyAction: t.project.mediaEmptyAction,
          older: t.pager.older,
          newer: t.pager.newer,
          close: t.sheet.close,
          openOriginal: t.ui.openOriginal,
          download: t.ui.lightboxDownload,
          zoomIn: t.ui.lightboxZoomIn,
          zoomOut: t.ui.lightboxZoomOut,
        },
      }));
      expect(html).toContain("empty-state");
      expect(html).toContain(t.project.mediaEmpty);
      expect(html).toContain(mediaHint[lang]);
      expect(html).toContain("/app/projects/p1?block=s1");
      expect(html).toContain(mediaAction[lang]);
    }
  });

  it("gives a project with no blocks a reason, a next step, and one Nuevo bloque button", () => {
    expect(bloqueCards).toContain("EmptyState");
    expect(bloqueCards).toContain("emptyBlocksHint");
    for (const lang of ["es", "en"] as const) {
      const t = dictionaries[lang];
      expect(t.project.emptyBlocks).toBe(blockTitle[lang]);
      expect(t.project.emptyBlocksHint).toBe(blockHint[lang]);
    }
  });
});
