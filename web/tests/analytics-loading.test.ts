import { describe, expect, it } from "vitest";
import { slowLoadPhase, updatedAgoLabel } from "@/lib/analytics/freshness";

const copy = { justNow: "Actualizado hace un momento", minutes: "Actualizado hace {count} min" };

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
