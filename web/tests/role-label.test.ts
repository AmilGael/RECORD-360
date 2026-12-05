import { describe, expect, it } from "vitest";
import { roleLabel, signatureCaption } from "@/lib/format/role";

describe("roleLabel", () => {
  it("uses the viewer's language and keeps an unknown role visible", () => {
    expect(roleLabel("SUPERVISOR", "es")).toBe("Supervisor");
    expect(roleLabel("RESIDENT", "en")).toBe("Resident");
    expect(roleLabel("MANAGER", "es")).toBe("Gerente");
    expect(roleLabel("CUSTOM", "en")).toBe("CUSTOM");
  });
});

describe("signatureCaption", () => {
  it("names who signed, with a localized role and a time, and never the raw enum", () => {
    const line = signatureCaption("Ana Pérez", "SUPERVISOR", new Date("2026-05-31T20:30:00Z"), "es");
    expect(line.startsWith("Ana Pérez · Supervisor · ")).toBe(true);
    expect(line).not.toContain("SUPERVISOR");
    expect(signatureCaption("Ana Perez", "RESIDENT", new Date("2026-05-31T20:30:00Z"), "en")).toContain("Resident");
  });
});
