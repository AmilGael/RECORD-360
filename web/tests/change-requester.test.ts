import { describe, expect, it } from "vitest";
import { changeRequesterLine } from "@/lib/cambios/requester";

const at = new Date("2026-05-31T20:30:00Z");

describe("changeRequesterLine", () => {
  it("names the requester and prints both coordinates", () => {
    const line = changeRequesterLine({
      name: "Ana Pérez", lat: 18.4861, lng: -69.9312, at, lang: "es", unknown: "Sin nombre",
    });
    expect(line.startsWith("Ana Pérez · 18.49°N 69.93°O · ")).toBe(true);
    expect(line).not.toContain("undefined");
  });

  it("uses the unknown label and omits a latitude that has no longitude", () => {
    const line = changeRequesterLine({
      name: "  ", lat: 18.48, lng: null, at, lang: "en", unknown: "No name",
    });
    expect(line.startsWith("No name · ")).toBe(true);
    expect(line).not.toContain("18.48");
    expect(line).not.toContain("°");
  });
});
