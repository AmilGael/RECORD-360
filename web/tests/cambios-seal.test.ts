import { describe, it, expect } from "vitest";
import {
  CHANGE_SEAL_VERSION_V1,
  CHANGE_SEAL_VERSION_V2,
  computeChangeSeal,
  computeChangeSealV2,
  verifyChangeSeal,
  type ChangeSealInput,
  type ChangeSealV2Input,
} from "@/lib/cambios/seal";

const base: ChangeSealInput = {
  code: "SC-1", title: "Refuerzo", description: "x",
  costImpact: "48000", daysImpact: 3,
  partidaIds: ["b", "a"], authorId: "u1",
  resolvedById: "u2", resolvedAt: new Date("2026-06-04T14:22:00Z"),
};

const baseV2: ChangeSealV2Input = {
  ...base,
  kind: "CHANGE",
  severity: "CRITICAL",
  resolutionNote: "Aprobado por gerencia",
  segmentIds: ["seg-2", "seg-1"],
};

describe("computeChangeSeal (v1)", () => {
  it("is a 64-char hex digest and deterministic", () => {
    const a = computeChangeSeal(base);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(computeChangeSeal(base));
  });
  it("is independent of partidaIds order", () => {
    expect(computeChangeSeal(base)).toBe(computeChangeSeal({ ...base, partidaIds: ["a", "b"] }));
  });
  it("changes when a sealed field changes", () => {
    expect(computeChangeSeal(base)).not.toBe(computeChangeSeal({ ...base, costImpact: "49000" }));
  });
});

describe("computeChangeSealV2 and verifyChangeSeal", () => {
  it("v2 is deterministic and independent of segmentIds and partidaIds order", () => {
    const a = computeChangeSealV2(baseV2);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(computeChangeSealV2({ ...baseV2, segmentIds: ["seg-1", "seg-2"], partidaIds: ["a", "b"] }));
  });

  it("v2 changes when kind, severity, resolutionNote, or segmentIds change", () => {
    const ref = computeChangeSealV2(baseV2);
    expect(ref).not.toBe(computeChangeSealV2({ ...baseV2, kind: "ALERT" }));
    expect(ref).not.toBe(computeChangeSealV2({ ...baseV2, severity: "IMPORTANT" }));
    expect(ref).not.toBe(computeChangeSealV2({ ...baseV2, resolutionNote: "Otro motivo" }));
    expect(ref).not.toBe(computeChangeSealV2({ ...baseV2, segmentIds: ["seg-1"] }));
  });

  it("verifyChangeSeal branches on sealVersion (keeps v1 working for legacy rows and verifies v2)", () => {
    const v1Seal = computeChangeSeal(base);
    expect(verifyChangeSeal({ ...baseV2, seal: v1Seal, sealVersion: CHANGE_SEAL_VERSION_V1 })).toBe(true);
    // Changing a v2-only field does not break legacy v1 verification.
    expect(verifyChangeSeal({ ...baseV2, kind: "ALERT", seal: v1Seal, sealVersion: CHANGE_SEAL_VERSION_V1 })).toBe(true);
    // Tampering a v1 field fails v1 verification.
    expect(verifyChangeSeal({ ...baseV2, title: "Tampered", seal: v1Seal, sealVersion: CHANGE_SEAL_VERSION_V1 })).toBe(false);

    const v2Seal = computeChangeSealV2(baseV2);
    expect(verifyChangeSeal({ ...baseV2, seal: v2Seal, sealVersion: CHANGE_SEAL_VERSION_V2 })).toBe(true);
    // Tampering a v2-only field fails v2 verification.
    expect(verifyChangeSeal({ ...baseV2, severity: "IMPORTANT", seal: v2Seal, sealVersion: CHANGE_SEAL_VERSION_V2 })).toBe(false);
    expect(verifyChangeSeal({ ...baseV2, resolutionNote: "Tampered", seal: v2Seal, sealVersion: CHANGE_SEAL_VERSION_V2 })).toBe(false);
    expect(verifyChangeSeal({ ...baseV2, segmentIds: ["seg-1"], seal: v2Seal, sealVersion: CHANGE_SEAL_VERSION_V2 })).toBe(false);
    // v1 seal is rejected when checked as v2 and unknown version returns false.
    expect(verifyChangeSeal({ ...baseV2, seal: v1Seal, sealVersion: CHANGE_SEAL_VERSION_V2 })).toBe(false);
    expect(verifyChangeSeal({ ...baseV2, seal: v2Seal, sealVersion: 99 })).toBe(false);
  });
});
