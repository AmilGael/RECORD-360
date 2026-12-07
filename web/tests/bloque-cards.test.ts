import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { dictionaries } from "@/i18n/dictionaries";

vi.mock("@/app/actions/admin", () => ({ deleteSegmentForm: async () => null }));
vi.mock("@/app/actions/lifecycle", () => ({ closeSegmentForm: async () => null, reopenSegmentForm: async () => null }));

const t = dictionaries.es;
const P = t.project;

async function render(canEdit: boolean, isOwner: boolean, deletable: boolean) {
  const { BloqueCards } = await import("@/components/bloque-cards");
  return renderToStaticMarkup(createElement(BloqueCards, {
    projectId: "p1",
    bloques: [{ id: "b1", name: "Torre", progress: 40, count: 3, deletable, closedAt: null }],
    ungroupedCount: 0, canEdit, isOwner,
    t: { ...P, ...t.lifecycle, close: P.panelClose },
  }));
}

describe("bloque card footer", () => {
  it("always has Ver bloque, and the menu only when an admin action exists", async () => {
    for (const [edit, owner, del, menu] of [[false, false, false, false], [false, true, false, false], [true, false, false, true], [false, true, true, true]] as const) {
      const html = await render(edit, owner, del);
      expect(html).toContain("bloque-card-actions");
      expect(html).toContain(P.openBloque);
      expect(html.includes(`aria-label="${P.moreActions}"`), `edit=${edit} owner=${owner} deletable=${del}`).toBe(menu);
    }
  });

  it("no longer puts Cerrar or Borrar bloque in the footer itself", async () => {
    const html = await render(true, true, true);
    expect(html).not.toContain(t.lifecycle.closeBlock);
    expect(html).not.toContain(P.deleteBloque);
  });
});
