import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { stepZoom } from "@/lib/planos/zoom";

describe("stepZoom", () => {
  it("steps between the fixed stops and stays on the ends", () => {
    expect(stepZoom(1, "in")).toBe(1.25);
    expect(stepZoom(1, "out")).toBe(0.75);
    expect(stepZoom(0.5, "out")).toBe(0.5);
    expect(stepZoom(3, "in")).toBe(3);
  });
});

describe("planos grid", () => {
  const grid = readFileSync(path.resolve(__dirname, "../src/components/planos-grid.tsx"), "utf8");

  it("opens a plan in the page instead of a new browser tab", () => {
    expect(grid).not.toContain('target="_blank"');
    expect(grid).toContain("PlanoViewer");
  });
});
