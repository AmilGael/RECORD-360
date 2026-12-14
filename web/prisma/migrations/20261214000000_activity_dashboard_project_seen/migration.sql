-- Activity dashboard: per-user per-site seen tracking + bounded-window indexes.

-- CreateTable
CREATE TABLE "ProjectSeen" (
    "userId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectSeen_pkey" PRIMARY KEY ("userId","projectId")
);

-- CreateIndex
CREATE INDEX "ProjectSeen_projectId_idx" ON "ProjectSeen"("projectId");
CREATE INDEX "Partida_projectId_createdAt_idx" ON "Partida"("projectId", "createdAt");
CREATE INDEX "Segment_projectId_createdAt_idx" ON "Segment"("projectId", "createdAt");
CREATE INDEX "Registro_serverCreatedAt_idx" ON "Registro"("serverCreatedAt");
CREATE INDEX "ChangeRequest_projectId_createdAt_idx" ON "ChangeRequest"("projectId", "createdAt");
CREATE INDEX "ChangeRequest_projectId_resolvedAt_idx" ON "ChangeRequest"("projectId", "resolvedAt");
CREATE INDEX "Document_projectId_createdAt_idx" ON "Document"("projectId", "createdAt");
CREATE INDEX "Signature_companyId_signedAt_idx" ON "Signature"("companyId", "signedAt");

-- AddForeignKey
ALTER TABLE "ProjectSeen" ADD CONSTRAINT "ProjectSeen_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProjectSeen" ADD CONSTRAINT "ProjectSeen_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row Level Security: every table in public is deny-all for Supabase PostgREST roles.
ALTER TABLE "ProjectSeen" ENABLE ROW LEVEL SECURITY;
