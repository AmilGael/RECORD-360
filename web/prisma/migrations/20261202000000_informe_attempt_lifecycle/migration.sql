BEGIN;

ALTER TYPE "InformeStatus" ADD VALUE 'QUEUED' BEFORE 'PENDING';
ALTER TABLE "Informe" ADD COLUMN "finishedAt" TIMESTAMP(3),
                     ADD COLUMN "retryOfId" TEXT;
CREATE UNIQUE INDEX "Informe_retryOfId_key" ON "Informe"("retryOfId");
ALTER TABLE "Informe" ADD CONSTRAINT "Informe_retryOfId_fkey"
  FOREIGN KEY ("retryOfId") REFERENCES "Informe"("id") ON DELETE SET NULL ON UPDATE CASCADE;

UPDATE "Informe" SET "finishedAt" = "generatedAt"
WHERE "status" = 'READY' AND "generatedAt" IS NOT NULL;

-- Only repair unfinished attempts on the two reported Santo Domingo dates.
-- Prisma timestamps are stored in UTC (04:00 UTC is local midnight).
WITH expired AS (
  UPDATE "Informe"
  SET "status" = 'FAILED', "finishedAt" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC',
      "errorMessage" = 'informeTimedOut'
  WHERE "status" = 'PENDING'
    AND "generatedAt" IS NULL
    AND "contentMd" = ''
    AND COALESCE("startedAt", "createdAt") <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - INTERVAL '5 minutes'
    AND (
      ("createdAt" >= TIMESTAMP '2026-09-07 04:00:00' AND "createdAt" < TIMESTAMP '2026-09-08 04:00:00')
      OR ("createdAt" >= TIMESTAMP '2026-09-21 04:00:00' AND "createdAt" < TIMESTAMP '2026-09-22 04:00:00')
    )
  RETURNING "id", "projectId", "requestedById"
)
INSERT INTO "Notification" ("id", "companyId", "userId", "type", "eventKey", "severity", "projectId", "title", "body", "link", "createdAt")
SELECT 'informe-timeout-' || e."id", p."companyId", u."id", 'informe.failed', 'informe.failed',
       'IMPORTANT', p."id", 'Informe falló', 'El informe superó el tiempo de generación.',
       '/app/projects/' || p."id" || '/informes', CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
FROM expired e
JOIN "Project" p ON p."id" = e."projectId"
JOIN "User" u ON u."id" = e."requestedById" AND u."companyId" = p."companyId" AND u."disabledAt" IS NULL;

COMMIT;
