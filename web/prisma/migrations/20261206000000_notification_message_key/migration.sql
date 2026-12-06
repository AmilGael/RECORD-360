-- Notification text per reader: a language-neutral message key and its raw params.
-- Both nullable; rows saved before this keep their stored Spanish title/body. No backfill.
ALTER TABLE "Notification" ADD COLUMN "messageKey" TEXT,
ADD COLUMN "messageParams" JSONB;
