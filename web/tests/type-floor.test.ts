import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const src = path.resolve(__dirname, "../src");

/** PDF point sizes, email HTML, and the offline sync modules stay out of the UI floor. */
const skipDirs = ["lib/report", "lib/email", "lib/offline"].map((dir) => path.join(src, dir));

function walk(dir: string, out: string[]) {
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name);
    if (skipDirs.some((skipped) => file === skipped || file.startsWith(skipped + path.sep))) continue;
    if (statSync(file).isDirectory()) walk(file, out);
    else if (/\.(css|tsx|ts)$/.test(name)) out.push(file);
  }
}

/**
 * CSS `font-size` and JSX `fontSize` literals. 1rem is the 16px root, and a
 * bare number in a style object is pixels.
 */
function underFloor(source: string): string[] {
  const found: string[] = [];
  const re = /font-size:\s*(\d*\.?\d+)(rem|px)|fontSize:\s*(["'])(\d*\.?\d+)(rem|px)\3|fontSize:\s*(\d*\.?\d+)(?![\d.])/g;
  for (const match of source.matchAll(re)) {
    const size = Number(match[1] ?? match[4] ?? match[6]);
    const unit = match[2] ?? match[5] ?? "px";
    const px = unit === "px" ? size : size * 16;
    if (px < 12) found.push(match[0]);
  }
  return found;
}

describe("R-30 type floor", () => {
  it("reads quoted, CSS and bare numeric sizes", () => {
    expect(underFloor(`style={{ fontSize: 11 }} style={{ fontSize: 11.5, opacity: 1 }}`)).toHaveLength(2);
    expect(underFloor(`style={{ fontSize: "0.7rem" }} a { font-size: 10px; }`)).toHaveLength(2);
    expect(underFloor(`style={{ fontSize: 12 }} style={{ fontSize: 110 }} style={{ fontSize: "0.75rem" }}`)).toEqual([]);
  });

  it("keeps public and app text at least 12px", () => {
    const files: string[] = [];
    walk(src, files);
    const bad: string[] = [];
    for (const file of files) {
      for (const hit of underFloor(readFileSync(file, "utf8"))) {
        bad.push(`${path.relative(src, file)}: ${hit}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("puts the login footer links on separate lines at 12px", () => {
    const login = readFileSync(path.join(src, "app/login/page.tsx"), "utf8");
    const css = readFileSync(path.join(src, "app/globals.css"), "utf8");
    expect(login).toContain('className="login-foot"');
    const foot = login.slice(login.indexOf('className="login-foot"'));
    expect(foot).not.toContain("space-between");
    expect(css).toMatch(/\.login-foot\s*\{[^}]*flex-direction:\s*column/);
    expect(css).toMatch(/\.login-foot\s*\{[^}]*font-size:\s*0\.75rem/);
  });

  it("leaves PDF point sizes alone", () => {
    const pdf = readFileSync(path.join(src, "lib/report/pdf.ts"), "utf8");
    expect(pdf).toContain(".fontSize(8)");
    expect(pdf).toContain(".fontSize(9)");
    expect(pdf).toContain(".fontSize(10)");
  });
});
