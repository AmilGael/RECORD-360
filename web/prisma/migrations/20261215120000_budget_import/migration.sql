-- AlterEnum
ALTER TYPE "AttachmentType" ADD VALUE 'SPREADSHEET';
ALTER TYPE "DocumentKind" ADD VALUE 'PRESUPUESTO';

-- CreateTable
CREATE TABLE "BudgetImport" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "importedById" TEXT NOT NULL,
    "lineCount" INTEGER NOT NULL,
    "createdSegmentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BudgetImport_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "Partida" ADD COLUMN "budgetImportId" TEXT,
ADD COLUMN "budgetCode" TEXT,
ADD COLUMN "budgetDescription" TEXT,
ADD COLUMN "budgetUnit" TEXT,
ADD COLUMN "budgetQuantity" DECIMAL(14,3),
ADD COLUMN "budgetSource" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "BudgetImport_documentId_key" ON "BudgetImport"("documentId");
CREATE INDEX "BudgetImport_projectId_idx" ON "BudgetImport"("projectId");
CREATE INDEX "BudgetImport_importedById_idx" ON "BudgetImport"("importedById");
CREATE INDEX "Partida_budgetImportId_idx" ON "Partida"("budgetImportId");

-- AddForeignKey
ALTER TABLE "BudgetImport" ADD CONSTRAINT "BudgetImport_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BudgetImport" ADD CONSTRAINT "BudgetImport_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BudgetImport" ADD CONSTRAINT "BudgetImport_importedById_fkey" FOREIGN KEY ("importedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Partida" ADD CONSTRAINT "Partida_budgetImportId_fkey" FOREIGN KEY ("budgetImportId") REFERENCES "BudgetImport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "BudgetImport" ENABLE ROW LEVEL SECURITY;
