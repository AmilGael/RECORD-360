import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("R-28 Solicitar acceso has one primary style", () => {
  it("keeps the in-page action orange and makes the header button an outline", () => {
    const page = readFileSync(path.resolve(__dirname, "../src/app/page.tsx"), "utf8");
    const css = readFileSync(path.resolve(__dirname, "../src/app/globals.css"), "utf8");
    const access = readFileSync(path.resolve(__dirname, "../src/app/request-access/page.tsx"), "utf8");
    const header = page.slice(page.indexOf("lp-nav-links"), page.indexOf("</header>"));
    expect(header).toContain('href="/request-access"');
    expect(header).toContain("btn-outline");
    expect(header).not.toContain("btn-ink");
    expect(header).not.toContain("btn-accent");
    const main = page.slice(page.indexOf("<main>"), page.indexOf("</main>"));
    expect(main.match(/btn-accent/g)).toHaveLength(2);
    expect(main).not.toContain("btn-ink");
    expect(access).toContain("btn-accent");
    expect(access).not.toContain("btn-ink");
    expect(css).toContain(".btn-outline");
  });
});
