import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PlanosGrid } from "@/components/planos-grid";
import { dictionaries } from "@/i18n/dictionaries";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));

const render = (lang: "es" | "en", fileType: string) =>
  renderToStaticMarkup(createElement(PlanosGrid, {
    docs: [{ id: "d", url: "/x", thumbUrl: null, name: "Fachada", fileName: null, fileType, kind: "PLANO", uploader: "Ana", dateText: "hoy" }],
    initialQuery: "", t: dictionaries[lang].planos,
  } as never));

describe("a plan without a miniature names its file type in words", () => {
  it.each([
    ["es", "IMAGE", "Imagen"],
    ["en", "IMAGE", "Image"],
    ["es", "PDF", "PDF"],
  ] as const)("%s %s", (lang, fileType, word) => {
    const html = render(lang, fileType);
    expect(html).toContain(`<span class="mono">${word}</span>`);
    expect(html).not.toContain(">IMAGE<");
  });
});
