-- R-06: Pendientes and its sidebar count read partidas by obra and conclusion,
-- and by obra and due date, on every /app page. Indexes only, no data change.
CREATE INDEX "Partida_projectId_completedAt_idx" ON "Partida"("projectId", "completedAt");
CREATE INDEX "Partida_projectId_dueDate_idx" ON "Partida"("projectId", "dueDate");
