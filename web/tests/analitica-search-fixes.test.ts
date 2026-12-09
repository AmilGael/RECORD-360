import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PROJECT_SEARCH_MAX_QUERY } from "@/lib/project/search-query";

const read = (rel: string) => readFileSync(path.resolve(__dirname, "..", rel), "utf8");

describe("Playwright E2E_PROD server reuse guard", () => {
  it("disables reuseExistingServer when E2E_PROD=1", () => {
    const cfg = read("playwright.config.ts");
    expect(cfg).toContain('const prod = process.env.E2E_PROD === "1"');
    expect(cfg).toContain("reuseExistingServer: !prod");
    expect(cfg).not.toMatch(/reuseExistingServer:\s*true/);
  });
});

describe("Analítica e2e chart-table disclosure assertion", () => {
  it("targets t.ui.viewDataTable and does not silently skip missing disclosure buttons", () => {
    const spec = read("e2e/analitica.spec.ts");
    expect(spec).toContain("t.ui.viewDataTable");
    expect(spec).not.toContain("t.project.analitica.viewData");
    expect(spec).not.toContain("disclosure.count() === 0");
    expect(spec).toContain("expect(checked");
  });
});

describe("ObraSearch error and max-length invariants", () => {
  it("clears and hides stale results on search failure and uses the shared max length", () => {
    const src = read("src/components/obra-search.tsx");
    const route = read("src/app/api/projects/[id]/search/route.ts");
    // The obra page may live in the (partidas) route group.
    const grouped = "src/app/app/projects/[id]/(partidas)/page.tsx";
    const page = read(
      existsSync(path.resolve(__dirname, "..", grouped)) ? grouped : "src/app/app/projects/[id]/page.tsx",
    );
    expect(PROJECT_SEARCH_MAX_QUERY).toBe(200);
    expect(src).toContain("setResults(null);");
    expect(src).toContain("{!failed && results && <ProjectSearchResultsPanel");
    expect(src).toContain("maxLength={PROJECT_SEARCH_MAX_QUERY}");
    expect(src).toContain("normalizeProjectSearchQuery");
    expect(route).toContain("normalizeProjectSearchQuery");
    expect(page).toContain("normalizeProjectSearchQuery");
  });
});
