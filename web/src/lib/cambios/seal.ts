// Server-only module: uses node:crypto and must never be imported into a
// client component. Canonical SHA-256 over the frozen change-order content.
// Field order is fixed and ID lists are sorted so the seal is stable
// regardless of input order.
//
// Versioning:
// - v1 (legacy rows, sealVersion = 1): original canonical payload. NEVER modify
//   its shape so existing sealed change requests keep verifying identically.
// - v2 (new integrations, sealVersion = 2): additionally commits to kind,
//   severity, resolutionNote, and sorted segmentIds.
import { createHash, timingSafeEqual } from "node:crypto";

export const CHANGE_SEAL_VERSION_V1 = 1 as const;
export const CHANGE_SEAL_VERSION_V2 = 2 as const;
export const CURRENT_CHANGE_SEAL_VERSION = CHANGE_SEAL_VERSION_V2;

export type ChangeSealInput = {
  code: string;
  title: string;
  description: string | null;
  costImpact: string | null;
  daysImpact: number | null;
  partidaIds: string[];
  authorId: string;
  resolvedById: string;
  resolvedAt: Date;
};

export type ChangeSealV2Input = ChangeSealInput & {
  kind: string;
  severity: string;
  resolutionNote: string | null;
  segmentIds: string[];
};

/** Legacy v1 change seal (do not alter payload — preserves verification for existing rows). */
export function computeChangeSeal(input: ChangeSealInput): string {
  const canonical = JSON.stringify({
    code: input.code,
    title: input.title,
    description: input.description,
    costImpact: input.costImpact,
    daysImpact: input.daysImpact,
    partidaIds: [...input.partidaIds].sort(),
    authorId: input.authorId,
    resolvedById: input.resolvedById,
    resolvedAt: input.resolvedAt.toISOString(),
  });
  return createHash("sha256").update(canonical).digest("hex");
}

/** Current v2 change seal: binds kind, severity, resolutionNote, and sorted segmentIds. */
export function computeChangeSealV2(input: ChangeSealV2Input): string {
  const canonical = JSON.stringify({
    sealVersion: CHANGE_SEAL_VERSION_V2,
    code: input.code,
    kind: input.kind,
    severity: input.severity,
    title: input.title,
    description: input.description,
    resolutionNote: input.resolutionNote,
    costImpact: input.costImpact,
    daysImpact: input.daysImpact,
    segmentIds: [...input.segmentIds].sort(),
    partidaIds: [...input.partidaIds].sort(),
    authorId: input.authorId,
    resolvedById: input.resolvedById,
    resolvedAt: input.resolvedAt.toISOString(),
  });
  return createHash("sha256").update(canonical).digest("hex");
}

export type VerifyChangeSealInput = Omit<ChangeSealV2Input, "resolvedById" | "resolvedAt"> & {
  seal: string | null;
  sealVersion?: number | null;
  resolvedById: string | null;
  resolvedAt: Date | null;
};

/** Verify a stored change-request seal, branching on `sealVersion` (1 vs 2). */
export function verifyChangeSeal(input: VerifyChangeSealInput): boolean {
  if (!input.seal || !input.resolvedById || !input.resolvedAt) return false;
  const version = input.sealVersion ?? CHANGE_SEAL_VERSION_V1;
  let expected: string;
  if (version === CHANGE_SEAL_VERSION_V1) {
    expected = computeChangeSeal({
      code: input.code,
      title: input.title,
      description: input.description,
      costImpact: input.costImpact,
      daysImpact: input.daysImpact,
      partidaIds: input.partidaIds,
      authorId: input.authorId,
      resolvedById: input.resolvedById,
      resolvedAt: input.resolvedAt,
    });
  } else if (version === CHANGE_SEAL_VERSION_V2) {
    expected = computeChangeSealV2({
      code: input.code,
      kind: input.kind,
      severity: input.severity,
      title: input.title,
      description: input.description,
      resolutionNote: input.resolutionNote,
      costImpact: input.costImpact,
      daysImpact: input.daysImpact,
      segmentIds: input.segmentIds,
      partidaIds: input.partidaIds,
      authorId: input.authorId,
      resolvedById: input.resolvedById,
      resolvedAt: input.resolvedAt,
    });
  } else {
    return false;
  }
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(input.seal, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}
