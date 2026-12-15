// The name and firma an informe prints. Each informe keeps its signer as they
// were when it was made; informes made before that snapshot existed fall back
// to the requester as they are now, field by field.
export type InformeSigner = { name: string | null; signatureKey: string | null };

export function informeSigner(
  informe: { requesterName: string | null; requesterSignatureKey: string | null },
  current: { name: string; signatureKey: string | null } | null,
): InformeSigner {
  return {
    name: informe.requesterName ?? current?.name ?? null,
    signatureKey: informe.requesterSignatureKey ?? current?.signatureKey ?? null,
  };
}
