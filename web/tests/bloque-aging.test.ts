import { describe, expect, it } from "vitest";
import { bloqueAging } from "@/lib/partida/aging";

// R-09: a bloque with nothing left open does not age either.

const NOW = Date.parse("2027-03-20T15:00:00Z");
const old = new Date(NOW - 20 * 86_400_000).toISOString();

describe("bloqueAging", () => {
  it("ages a bloque that still has open partidas", () => {
    expect(bloqueAging(old, { closed: false, partidas: [{ completed: true }, { completed: false }] }, NOW)).toBe("14");
    expect(bloqueAging(old, { closed: false, partidas: [] }, NOW)).toBe("14");
  });

  it("does not age a closed bloque or one whose partidas are all concluded", () => {
    expect(bloqueAging(old, { closed: true, partidas: [{ completed: false }] }, NOW)).toBeNull();
    expect(bloqueAging(old, { closed: false, partidas: [{ completed: true }, { completed: true }] }, NOW)).toBeNull();
  });
});
