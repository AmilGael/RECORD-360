import { describe, it, expect, vi } from "vitest";
import { prepareAttachments } from "@/lib/registro/upload";
import type { Storage } from "@/lib/storage/types";
import { rejectedText } from "./helpers/user-message";
import { makeFixtureFile, makePngBuffer } from "./helpers/fixtures";

const okStorage: Storage = {
  put: async () => ({ key: "k.png", url: "/api/media/k.png" }),
  get: async () => {
    throw new Error("unused");
  },
};

describe("prepareAttachments", () => {
  it("returns an empty list when there are no files", async () => {
    expect(await prepareAttachments([], okStorage)).toEqual([]);
  });

  it("skips empty (0-byte) files before counting toward the max file limit", async () => {
    const empty = new File([], "x.png", { type: "image/png" });
    expect(await prepareAttachments([empty], okStorage)).toEqual([]);
    const tenValidPlusEmpty = [
      ...Array.from({ length: 10 }, (_, i) => makeFixtureFile(`f${i}.png`, "image/png")),
      empty,
    ];
    expect(await prepareAttachments(tenValidPlusEmpty, okStorage)).toHaveLength(10);
  });

  it("uploads multiple images with a content sha256 and IMAGE type", async () => {
    const a = makeFixtureFile("a.png", "image/png");
    const b = makeFixtureFile("b.jpg", "image/jpeg");
    const out = await prepareAttachments([a, b], okStorage);
    expect(out).toHaveLength(2);
    for (const att of out) {
      expect(att.fileType).toBe("IMAGE");
      expect(att.url).toBe("/api/media/k.png");
      expect(att.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(out[0].sha256).not.toBe(out[1].sha256);
  });

  it("validates ALL files (including magic bytes) before any storage.put", async () => {
    const putSpy = vi.fn(async () => ({ key: "k.png", url: "/api/media/k.png" }));
    const spy: Storage = {
      put: putSpy,
      get: async () => {
        throw new Error("unused");
      },
    };
    const good = makeFixtureFile("good.png", "image/png");
    const spoofed = new File([new Uint8Array([1, 2, 3, 4])], "evil.png", { type: "image/png" });
    expect(await rejectedText(prepareAttachments([good, spoofed], spy))).toMatch(/no permitido/i);
    expect(putSpy).not.toHaveBeenCalled();
  });

  it("rejects a disallowed type before touching storage", async () => {
    let called = false;
    const spy: Storage = {
      put: async () => {
        called = true;
        return { key: "", url: "" };
      },
      get: async () => {
        throw new Error("unused");
      },
    };
    const svg = new File([new Uint8Array([1])], "evil.svg", { type: "image/svg+xml" });
    expect(await rejectedText(prepareAttachments([svg], spy))).toMatch(/no permitido/i);
    expect(called).toBe(false);
  });

  it("rolls back already-stored keys when a later storage.put fails", async () => {
    const removed: string[] = [];
    let count = 0;
    const flaky: Storage = {
      put: async () => {
        count++;
        if (count === 2) throw new Error("disk full");
        return { key: `stored-${count}.png`, url: `/api/media/stored-${count}.png` };
      },
      get: async () => {
        throw new Error("unused");
      },
      remove: async (k) => {
        removed.push(k);
      },
    };
    const a = makeFixtureFile("a.png", "image/png");
    const b = makeFixtureFile("b.png", "image/png");
    expect(await rejectedText(prepareAttachments([a, b], flaky))).toMatch(/no se pudo guardar/i);
    expect(removed).toEqual(["stored-1.png"]);
  });

  it("maps a storage failure to a generic error", async () => {
    const failing: Storage = {
      put: async () => {
        throw new Error("disk full");
      },
      get: async () => {
        throw new Error("unused");
      },
    };
    const f = makeFixtureFile("p.png", "image/png");
    expect(await rejectedText(prepareAttachments([f], failing))).toMatch(/no se pudo guardar/i);
  });

  it("rejects more than 10 files", async () => {
    const many = Array.from({ length: 11 }, (_, i) => makeFixtureFile(`f${i}.png`, "image/png"));
    expect(await rejectedText(prepareAttachments(many, okStorage))).toMatch(/demasiados|too many|máx/i);
  });

  it("rejects a file larger than the per-type limit", async () => {
    // IMAGE cap is 15 MB (multimodal per-type caps); 16 MB must be rejected.
    const big = new File([new Uint8Array(makePngBuffer(10, 10, 16 * 1024 * 1024))], "big.png", { type: "image/png" });
    expect(await rejectedText(prepareAttachments([big], okStorage))).toMatch(/grande|large|máx/i);
  });
});
