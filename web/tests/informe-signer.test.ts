import { describe, expect, it } from "vitest";
import { informeSigner } from "@/lib/informes/signer";

describe("informeSigner", () => {
  it("prefers the name and firma stored on the informe", () => {
    expect(informeSigner({ requesterName: "Ana Vieja", requesterSignatureKey: "old.png" }, { name: "Ana Nueva", signatureKey: "new.png" }))
      .toEqual({ name: "Ana Vieja", signatureKey: "old.png" });
  });
  it("falls back to the current user for informes made before the snapshot", () => {
    expect(informeSigner({ requesterName: null, requesterSignatureKey: null }, { name: "Ana", signatureKey: "k.png" }))
      .toEqual({ name: "Ana", signatureKey: "k.png" });
    expect(informeSigner({ requesterName: null, requesterSignatureKey: null }, null)).toEqual({ name: null, signatureKey: null });
  });
  it("falls back per field", () => {
    expect(informeSigner({ requesterName: "Ana Vieja", requesterSignatureKey: null }, { name: "Ana Nueva", signatureKey: "new.png" }))
      .toEqual({ name: "Ana Vieja", signatureKey: "new.png" });
    expect(informeSigner({ requesterName: null, requesterSignatureKey: "old.png" }, null))
      .toEqual({ name: null, signatureKey: "old.png" });
  });
});
