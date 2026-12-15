-- Supervisiones: one sealed walkthrough per save, with observations, photos,
-- replies and read receipts. RLS is deny-all for anon/authenticated; the
-- Prisma owner bypasses it, same as the other public tables.

CREATE TYPE "SupervisionPriority" AS ENUM ('LOW', 'MEDIUM', 'CRITICAL');

CREATE TABLE "Supervision" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "authorRole" "Role" NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "clientCapturedAt" TIMESTAMP(3) NOT NULL,
    "serverCreatedAt" TIMESTAMP(3) NOT NULL,
    "signatureKey" TEXT NOT NULL,
    "signatureSha256" TEXT NOT NULL,
    "seal" TEXT NOT NULL,

    CONSTRAINT "Supervision_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Supervision_projectId_idempotencyKey_key" ON "Supervision"("projectId", "idempotencyKey");
CREATE INDEX "Supervision_projectId_serverCreatedAt_id_idx" ON "Supervision"("projectId", "serverCreatedAt" DESC, "id" DESC);

ALTER TABLE "Supervision" ADD CONSTRAINT "Supervision_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Supervision" ADD CONSTRAINT "Supervision_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "SupervisionObservation" (
    "id" TEXT NOT NULL,
    "supervisionId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "segmentId" TEXT,
    "segmentName" TEXT,
    "priority" "SupervisionPriority" NOT NULL,
    "description" TEXT NOT NULL,

    CONSTRAINT "SupervisionObservation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SupervisionObservation_supervisionId_position_key" ON "SupervisionObservation"("supervisionId", "position");
CREATE INDEX "SupervisionObservation_supervisionId_idx" ON "SupervisionObservation"("supervisionId");

ALTER TABLE "SupervisionObservation" ADD CONSTRAINT "SupervisionObservation_supervisionId_fkey" FOREIGN KEY ("supervisionId") REFERENCES "Supervision"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupervisionObservation" ADD CONSTRAINT "SupervisionObservation_segmentId_fkey" FOREIGN KEY ("segmentId") REFERENCES "Segment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "SupervisionPhoto" (
    "id" TEXT NOT NULL,
    "observationId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "pdfKey" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "pdfSha256" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,

    CONSTRAINT "SupervisionPhoto_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SupervisionPhoto_observationId_position_key" ON "SupervisionPhoto"("observationId", "position");
CREATE UNIQUE INDEX "SupervisionPhoto_key_key" ON "SupervisionPhoto"("key");
CREATE INDEX "SupervisionPhoto_observationId_idx" ON "SupervisionPhoto"("observationId");

ALTER TABLE "SupervisionPhoto" ADD CONSTRAINT "SupervisionPhoto_observationId_fkey" FOREIGN KEY ("observationId") REFERENCES "SupervisionObservation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "SupervisionReply" (
    "id" TEXT NOT NULL,
    "supervisionId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "authorRole" "Role" NOT NULL,
    "text" TEXT NOT NULL,
    "prevHash" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "serverCreatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupervisionReply_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SupervisionReply_supervisionId_position_key" ON "SupervisionReply"("supervisionId", "position");
CREATE INDEX "SupervisionReply_supervisionId_serverCreatedAt_idx" ON "SupervisionReply"("supervisionId", "serverCreatedAt");

ALTER TABLE "SupervisionReply" ADD CONSTRAINT "SupervisionReply_supervisionId_fkey" FOREIGN KEY ("supervisionId") REFERENCES "Supervision"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupervisionReply" ADD CONSTRAINT "SupervisionReply_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "SupervisionRead" (
    "supervisionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "readAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupervisionRead_pkey" PRIMARY KEY ("supervisionId","userId")
);

CREATE INDEX "SupervisionRead_userId_idx" ON "SupervisionRead"("userId");

ALTER TABLE "SupervisionRead" ADD CONSTRAINT "SupervisionRead_supervisionId_fkey" FOREIGN KEY ("supervisionId") REFERENCES "Supervision"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupervisionRead" ADD CONSTRAINT "SupervisionRead_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "SupervisionPhotoStaging" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "clientPhotoId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "pdfKey" TEXT NOT NULL,
    "sha256" TEXT,
    "pdfSha256" TEXT,
    "bytes" INTEGER,
    "width" INTEGER,
    "height" INTEGER,
    "verifiedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupervisionPhotoStaging_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SupervisionStaging_project_key_photo_key" ON "SupervisionPhotoStaging"("projectId", "idempotencyKey", "clientPhotoId");
CREATE INDEX "SupervisionPhotoStaging_expiresAt_idx" ON "SupervisionPhotoStaging"("expiresAt");
CREATE INDEX "SupervisionPhotoStaging_userId_createdAt_idx" ON "SupervisionPhotoStaging"("userId", "createdAt");

ALTER TABLE "SupervisionPhotoStaging" ADD CONSTRAINT "SupervisionPhotoStaging_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupervisionPhotoStaging" ADD CONSTRAINT "SupervisionPhotoStaging_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Supervision" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SupervisionObservation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SupervisionPhoto" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SupervisionReply" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SupervisionRead" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SupervisionPhotoStaging" ENABLE ROW LEVEL SECURITY;
