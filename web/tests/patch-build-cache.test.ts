import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import nextConfig from "../next.config";
import { patchesFingerprint } from "@/lib/build/patches-fingerprint";

// patch-package edits files inside node_modules without changing the package
// version, and Next's build cache tells node_modules apart by version alone. A
// build that restores .next/cache (any rebuild, or a deploy) therefore kept the
// unpatched code, with no warning. The cache key has to include the patches.

describe("a changed patch rebuilds instead of reusing the build cache", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "patches-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("gives a new fingerprint when a patch is added or edited", () => {
    const none = patchesFingerprint(path.join(dir, "missing"));
    writeFileSync(path.join(dir, "a.patch"), "one");
    const first = patchesFingerprint(dir);
    writeFileSync(path.join(dir, "a.patch"), "two");
    const edited = patchesFingerprint(dir);
    writeFileSync(path.join(dir, "b.patch"), "three");
    const added = patchesFingerprint(dir);

    expect(new Set([none, first, edited, added]).size).toBe(4);
    expect(patchesFingerprint(dir)).toBe(added);
  });

  it("puts the fingerprint of web/patches in the webpack cache key", () => {
    const config = { cache: { type: "filesystem", version: "next" } };
    nextConfig.webpack!(config as never, {} as never);
    expect(config.cache.version).toBe(`next|patches:${patchesFingerprint(path.resolve(__dirname, "../patches"))}`);
  });

  it("leaves a build without a cache alone", () => {
    const config = { cache: false };
    expect(nextConfig.webpack!(config as never, {} as never)).toEqual({ cache: false });
  });

  it("keeps the separate build worker, which a webpack hook would otherwise turn off", () => {
    expect(nextConfig.experimental?.webpackBuildWorker).toBe(true);
  });
});
