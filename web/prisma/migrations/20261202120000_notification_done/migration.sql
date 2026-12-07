-- R-05: "Hecho" clears a notification from the inbox. The row is kept.
ALTER TABLE "Notification" ADD COLUMN "doneAt" TIMESTAMP(3);
