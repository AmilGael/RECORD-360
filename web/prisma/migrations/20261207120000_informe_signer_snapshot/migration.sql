-- The signer's name and firma as they were when the informe was made, so a
-- later rename or new firma never changes an informe already issued.
-- Nullable: informes made before this change fall back to the current user.
ALTER TABLE "Informe" ADD COLUMN "requesterName" TEXT, ADD COLUMN "requesterSignatureKey" TEXT;
