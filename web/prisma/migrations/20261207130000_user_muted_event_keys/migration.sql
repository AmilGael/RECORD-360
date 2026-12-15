-- In-app notification muting (settings #notificaciones): the event keys this user
-- chose to silence. Only non-critical activity keys are honored (MUTABLE_EVENT_KEYS);
-- CRITICAL severity always arrives. Additive, defaults to nothing muted. No backfill.
ALTER TABLE "User" ADD COLUMN "mutedEventKeys" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
