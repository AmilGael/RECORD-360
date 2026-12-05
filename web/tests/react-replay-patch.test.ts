import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// react/react#37584, fixed upstream by react/react#35494 (React 19.3.0, not
// backported). The behaviour is tested in a browser by
// e2e/hydration-replay.spec.ts; this catches a node_modules the patch missed.

const ROOT = path.resolve(__dirname, "..");

const FILES = [
  "node_modules/next/dist/compiled/react-dom/cjs/react-dom-client.development.js",
  "node_modules/next/dist/compiled/react-dom/cjs/react-dom-client.production.js",
  "node_modules/next/dist/compiled/react-dom/cjs/react-dom-profiling.development.js",
  "node_modules/next/dist/compiled/react-dom/cjs/react-dom-profiling.profiling.js",
  "node_modules/next/dist/compiled/react-dom-experimental/cjs/react-dom-client.development.js",
  "node_modules/next/dist/compiled/react-dom-experimental/cjs/react-dom-client.production.js",
  "node_modules/next/dist/compiled/react-dom-experimental/cjs/react-dom-profiling.development.js",
  "node_modules/next/dist/compiled/react-dom-experimental/cjs/react-dom-profiling.profiling.js",
  "node_modules/next/dist/compiled/react-dom-experimental/cjs/react-dom-unstable_testing.development.js",
  "node_modules/next/dist/compiled/react-dom-experimental/cjs/react-dom-unstable_testing.production.js",
];

// The replay of an HTML element (tag 5) must rewind the hydration cursor first.
const REWIND_ON_REPLAY = /case 5:\s+resetHooksOnUnwind\((\w+)\);\s+popHydrationStateOnInterruptedWork\(\1\);/;

const NOT_APPLIED =
  "The hydration replay patch is not applied to node_modules. Run `npm install` (or `npx patch-package`). If this Next version's React already contains react/react#35494, delete patches/next+15.5.18+002+hydration-replay.patch.";

describe("bundled react-dom rewinds the hydration cursor when it replays an element", () => {
  it("calls the rewind in every Next 15.5.18 react-dom copy", () => {
    for (const rel of FILES) {
      const source = readFileSync(path.join(ROOT, rel), "utf8");
      expect(REWIND_ON_REPLAY.test(source), `${rel}\n${NOT_APPLIED}`).toBe(true);
      expect(source, `${rel}\n${NOT_APPLIED}`).toContain("function popHydrationStateOnInterruptedWork(fiber) {");
    }
  });
});
