-- R-06: optional calendar due date on a partida. Not part of any registro, hash or seal.
ALTER TABLE "Partida" ADD COLUMN "dueDate" DATE;
