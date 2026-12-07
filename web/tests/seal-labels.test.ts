import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RecordCard } from "@/components/record-card";
import { dictionaries } from "@/i18n/dictionaries";

const HASH = "ab13b429".repeat(8);
const TARGET = "cd57ef01".repeat(8);

const render = (lang: "es" | "en") =>
  renderToStaticMarkup(createElement(RecordCard, {
    r: {
      id: "r1", category: null, text: "Curado", gpsLat: null, gpsLng: null, serverCreatedAt: new Date("2026-05-31T08:42:00Z"),
      clientCapturedAt: null, hash: HASH, idempotencyKey: null, attachments: [], location: null,
      replyTo: { id: "r0", text: "Vaciado", hash: TARGET },
    } as never,
    t: { ...dictionaries[lang].record, categories: dictionaries[lang].composer.categories, sealWord: dictionaries[lang].signatures.sealLabel, media: { close: dictionaries[lang].sheet.close, prev: dictionaries[lang].pager.newer, next: dictionaries[lang].pager.older, open: dictionaries[lang].ui.openOriginal, download: dictionaries[lang].ui.lightboxDownload, zoomIn: dictionaries[lang].ui.lightboxZoomIn, zoomOut: dictionaries[lang].ui.lightboxZoomOut } },
    lang,
  }));

describe("record card seal", () => {
  it.each(["es", "en"] as const)("shows a plain label and keeps both full hashes closed behind it (%s)", (lang) => {
    const html = render(lang);
    expect(html).not.toContain("HASH");
    expect(html).not.toMatch(/ab13b429…|cd57ef01…/);
    expect(html).toContain(dictionaries[lang].record.sealImmutable);
    expect(html).toContain('aria-expanded="false"');
    for (const value of [HASH, TARGET]) expect(html).toMatch(new RegExp(`hidden=""><span class="seal-digest">${value}<`));
  });

  it("has the label in both languages", () => {
    expect(dictionaries.es.record.sealImmutable).toBe("Sello inalterable");
    expect(dictionaries.en.record.sealImmutable).toBe("Immutable seal");
  });
});
