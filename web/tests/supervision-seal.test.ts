import { describe, expect, it } from "vitest";
import {
  canonicalSupervision,
  replySeal,
  supervisionSeal,
  verifyReplyChain,
  verifySupervisionSeal,
  type SealInput,
} from "@/lib/supervision/seal";
import { GENESIS_HASH } from "@/lib/supervision/limits";

const baseInput: SealInput = {
  projectId: "proj-1",
  authorId: "user-1",
  authorName: "Ada",
  authorRole: "SUPERVISOR",
  startedAt: "2026-12-14T12:00:00.000Z",
  clientCapturedAt: "2026-12-14T13:00:00.000Z",
  serverCreatedAt: "2026-12-14T13:00:01.000Z",
  signatureSha256: "ab".repeat(32),
  observations: [
    {
      segmentName: "Sala",
      priority: "CRITICAL",
      description: "Fisura",
      photos: [{ sha256: "11".repeat(32), pdfSha256: "22".repeat(32) }],
    },
  ],
};

describe("supervision seal (unit)", () => {
  it("breaks when any hashed field changes", () => {
    const seal = supervisionSeal(baseInput);
    expect(verifySupervisionSeal(baseInput, seal)).toBe(true);
    const tweaks: SealInput[] = [
      { ...baseInput, projectId: "other" },
      { ...baseInput, authorId: "other" },
      { ...baseInput, authorName: "Other" },
      { ...baseInput, authorRole: "ADMIN" },
      { ...baseInput, startedAt: "2026-12-15T12:00:00.000Z" },
      { ...baseInput, clientCapturedAt: "2026-12-14T13:00:02.000Z" },
      { ...baseInput, serverCreatedAt: "2026-12-14T13:00:03.000Z" },
      { ...baseInput, signatureSha256: "cd".repeat(32) },
      { ...baseInput, observations: [{ ...baseInput.observations[0], segmentName: "Cocina" }] },
      { ...baseInput, observations: [{ ...baseInput.observations[0], segmentName: null }] },
      { ...baseInput, observations: [{ ...baseInput.observations[0], priority: "LOW" }] },
      { ...baseInput, observations: [{ ...baseInput.observations[0], description: "Otra" }] },
      { ...baseInput, observations: [{ ...baseInput.observations[0], photos: [{ sha256: "33".repeat(32), pdfSha256: "22".repeat(32) }] }] },
      { ...baseInput, observations: [{ ...baseInput.observations[0], photos: [{ sha256: "11".repeat(32), pdfSha256: "44".repeat(32) }] }] },
    ];
    for (const tweak of tweaks) expect(verifySupervisionSeal(tweak, seal)).toBe(false);
  });

  it("still verifies when a stored observation's mutable segmentId FK becomes null", () => {
    // Simulate a DB observation row whose Segment FK is later cleared via ON DELETE SET NULL
    // while its snapshotted segmentName stays intact.
    const beforeDelete = {
      ...baseInput,
      observations: [{ ...baseInput.observations[0], segmentId: "seg-123" }],
    };
    const afterDelete = {
      ...baseInput,
      observations: [{ ...baseInput.observations[0], segmentId: null }],
    };

    const seal = supervisionSeal(beforeDelete);
    expect(canonicalSupervision(beforeDelete)).not.toContain("segmentId");
    expect(canonicalSupervision(afterDelete)).toBe(canonicalSupervision(beforeDelete));
    expect(verifySupervisionSeal(afterDelete, seal)).toBe(true);
  });

  it("verifies a valid reply chain and rejects tampering or reordering", () => {
    const r0 = {
      supervisionId: "sup-1",
      position: 0,
      authorId: "u1",
      authorName: "Rita",
      authorRole: "RESIDENT",
      text: "Recibido",
      prevHash: GENESIS_HASH,
    };
    const h0 = replySeal(r0);
    const r1 = {
      supervisionId: "sup-1",
      position: 1,
      authorId: "u2",
      authorName: "Ada",
      authorRole: "ADMIN",
      text: "Corregido",
      prevHash: h0,
    };
    const h1 = replySeal(r1);
    const chain = [
      { ...r0, hash: h0 },
      { ...r1, hash: h1 },
    ];
    expect(verifyReplyChain("sup-1", chain, GENESIS_HASH)).toBe(true);
    expect(verifyReplyChain("sup-1", [{ ...chain[0], text: "Alterado" }, chain[1]], GENESIS_HASH)).toBe(false);
    expect(verifyReplyChain("sup-1", [chain[1], chain[0]], GENESIS_HASH)).toBe(false);
  });
});
