import { createHash } from "node:crypto";
import type { Role, SupervisionPriority } from "@prisma/client";

export type SealPhoto = { sha256: string; pdfSha256: string };

export type SealObservation = {
  segmentId: string | null;
  segmentName: string | null;
  priority: SupervisionPriority;
  description: string;
  photos: SealPhoto[];
};

export type SealInput = {
  projectId: string;
  authorId: string;
  authorName: string;
  authorRole: Role | string;
  startedAt: string;
  clientCapturedAt: string;
  serverCreatedAt: string;
  observations: SealObservation[];
  signatureSha256: string;
};

export type ReplySealInput = {
  supervisionId: string;
  position: number;
  authorId: string;
  authorName: string;
  authorRole: Role | string;
  text: string;
  prevHash: string;
};

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** Canonical JSON. Key order is part of the hash. */
export function canonicalSupervision(input: SealInput): string {
  return JSON.stringify({
    projectId: input.projectId,
    authorId: input.authorId,
    authorName: input.authorName,
    authorRole: input.authorRole,
    startedAt: input.startedAt,
    clientCapturedAt: input.clientCapturedAt,
    serverCreatedAt: input.serverCreatedAt,
    observations: input.observations.map((observation) => ({
      segmentId: observation.segmentId,
      segmentName: observation.segmentName,
      priority: observation.priority,
      description: observation.description,
      photos: observation.photos.map((photo) => ({
        sha256: photo.sha256,
        pdfSha256: photo.pdfSha256,
      })),
    })),
    signatureSha256: input.signatureSha256,
  });
}

export function supervisionSeal(input: SealInput): string {
  return sha256(canonicalSupervision(input));
}

export function canonicalReply(input: ReplySealInput): string {
  return JSON.stringify({
    supervisionId: input.supervisionId,
    position: input.position,
    authorId: input.authorId,
    authorName: input.authorName,
    authorRole: input.authorRole,
    text: input.text,
    prevHash: input.prevHash,
  });
}

export function replySeal(input: ReplySealInput): string {
  return sha256(canonicalReply(input));
}

export function verifySupervisionSeal(input: SealInput, seal: string): boolean {
  return supervisionSeal(input) === seal;
}

/**
 * True when every reply's hash matches its bytes and chains to the previous
 * hash. Order is the stored position order. A swap or a changed byte fails.
 */
export function verifyReplyChain(
  supervisionId: string,
  replies: Array<ReplySealInput & { hash: string }>,
  genesis: string,
): boolean {
  let prev = genesis;
  for (const reply of replies) {
    if (reply.prevHash !== prev) return false;
    if (replySeal({ ...reply, supervisionId, prevHash: reply.prevHash }) !== reply.hash) return false;
    prev = reply.hash;
  }
  return true;
}
