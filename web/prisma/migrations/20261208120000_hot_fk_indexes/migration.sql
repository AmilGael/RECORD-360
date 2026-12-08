-- Additive hot foreign-key indexes for tenant, ledger, signature, and document lookups.
CREATE INDEX IF NOT EXISTS "Project_companyId_idx" ON "Project"("companyId");
CREATE INDEX IF NOT EXISTS "User_companyId_idx" ON "User"("companyId");
CREATE INDEX IF NOT EXISTS "Registro_locationId_idx" ON "Registro"("locationId");
CREATE INDEX IF NOT EXISTS "Registro_changeRequestId_idx" ON "Registro"("changeRequestId");
CREATE INDEX IF NOT EXISTS "Signature_signerId_idx" ON "Signature"("signerId");
CREATE INDEX IF NOT EXISTS "Document_segmentId_idx" ON "Document"("segmentId");
