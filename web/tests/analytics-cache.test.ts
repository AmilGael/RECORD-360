import { describe, expect, it, beforeEach } from "vitest";
import { cachedByObra, clearObraCache, slowLoadPhase, updatedAgoLabel } from "@/lib/analytics/cache";

const copy = { justNow: "Actualizado hace un momento", minutes: "Actualizado hace {count} min" };

describe("cachedByObra", () => {
  beforeEach(() => clearObraCache());

  it("reuses one obra cache and keeps another company out of it", async () => {
    let loads = 0;
    const load = async () => {
      loads += 1;
      return { n: loads };
    };
    const first = await cachedByObra("co-a:obra-1", 1_000, 60_000, load);
    const warm = await cachedByObra("co-a:obra-1", 30_000, 60_000, load);
    const other = await cachedByObra("co-b:obra-1", 30_000, 60_000, load);
    expect(first.value).toEqual({ n: 1 });
    expect(warm).toEqual({ value: { n: 1 }, generatedAt: 1_000 });
    expect(other.value).toEqual({ n: 2 });
    expect(loads).toBe(2);
  });

  it("loads again after the cache window", async () => {
    let loads = 0;
    const load = async () => ({ n: ++loads });
    await cachedByObra("co-a:obra-1", 0, 60_000, load);
    const next = await cachedByObra("co-a:obra-1", 60_000, 60_000, load);
    expect(next.value).toEqual({ n: 2 });
    expect(next.generatedAt).toBe(60_000);
  });
});

describe("updatedAgoLabel", () => {
  it("says just now under a minute and then counts minutes", () => {
    expect(updatedAgoLabel(0, 30_000, copy)).toBe("Actualizado hace un momento");
    expect(updatedAgoLabel(0, 5 * 60_000, copy)).toBe("Actualizado hace 5 min");
  });
});

describe("slowLoadPhase", () => {
  it("stays blank under a second, then a skeleton, then a message", () => {
    expect(slowLoadPhase(0)).toBe("wait");
    expect(slowLoadPhase(999)).toBe("wait");
    expect(slowLoadPhase(1_000)).toBe("skel");
    expect(slowLoadPhase(9_999)).toBe("skel");
    expect(slowLoadPhase(10_000)).toBe("slow");
  });
});
