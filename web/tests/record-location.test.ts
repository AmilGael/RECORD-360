import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { formatCoords } from "@/lib/format/coords";
import { gpsFixState, gpsErrorState } from "@/lib/ui/gps";
import { RecordCard } from "@/components/record-card";
import { dictionaries } from "@/i18n/dictionaries";

const registro = (gps: { lat: number; lng: number } | null) => ({
  id: "r1", partidaId: "p", authorId: "u", category: null, text: "Vaciado", progressPct: null,
  gpsLat: gps?.lat ?? null, gpsLng: gps?.lng ?? null, locationId: null, serverCreatedAt: new Date("2026-05-31T08:42:00Z"),
  clientCapturedAt: null, hash: "ab13b429aaaaaaaaaaaaaaaa1234", prevHash: null, correctionOfId: null,
  replyToId: null, reminderDueAt: null, reminderResolvedAt: null, idempotencyKey: null,
  attachments: [], location: null,
});

const render = (lang: "es" | "en", gps: { lat: number; lng: number } | null) =>
  renderToStaticMarkup(createElement(RecordCard, {
    r: registro(gps) as never, t: { ...dictionaries[lang].record, categories: dictionaries[lang].composer.categories, media: { close: dictionaries[lang].sheet.close, prev: dictionaries[lang].pager.newer, next: dictionaries[lang].pager.older, open: dictionaries[lang].ui.openOriginal, download: dictionaries[lang].ui.lightboxDownload, zoomIn: dictionaries[lang].ui.lightboxZoomIn, zoomOut: dictionaries[lang].ui.lightboxZoomOut } }, lang,
  }));

describe("formatCoords", () => {
  it("writes degrees with hemispheres, Oeste as O in Spanish", () => {
    expect(formatCoords(18.4801, -69.9312, "es")).toBe("18.48°N 69.93°O");
    expect(formatCoords(18.4801, -69.9312, "en")).toBe("18.48°N 69.93°W");
  });
  it("marks south and east", () => {
    expect(formatCoords(-33.9, 151.2, "es")).toBe("33.90°S 151.20°E");
  });
});

describe("gps state", () => {
  it("accepts an in-range fix and rejects an impossible one", () => {
    expect(gpsFixState(18.48, -69.93)).toBe("acquired");
    expect(gpsFixState(91, 0)).toBe("invalid");
    expect(gpsFixState(Number.NaN, 0)).toBe("invalid");
  });
  it("maps the browser's error codes", () => {
    expect(gpsErrorState(1)).toBe("denied");
    expect(gpsErrorState(2)).toBe("unavailable");
    expect(gpsErrorState(3)).toBe("timeout");
  });
});

describe("saved entry location chip", () => {
  it("warns when the entry was sealed without location", () => {
    const html = render("es", null);
    expect(html).toContain("Sellado sin ubicación");
    expect(html).toContain("location-chip is-missing");
    expect(html).not.toContain("sin GPS");
    expect(html).toContain(">ab13b429aaaaaaaaaaaaaaaa1234<");
  });
  it("shows the coordinates when it has them", () => {
    const html = render("en", { lat: 18.4801, lng: -69.9312 });
    expect(html).toContain("Sealed · 18.48°N 69.93°W");
    expect(html).not.toContain("is-missing");
  });
});
