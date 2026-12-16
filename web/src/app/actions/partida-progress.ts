"use server";
import { prisma } from "@/lib/db";
import { parseProgressPct } from "@/lib/registro/validate";
import { requireProjectStructureAccess, projectAccessWhere } from "@/lib/authz/projects";
import { revalidatePath } from "next/cache";
import { requireFreshSession } from "@/lib/auth/session";
import { UserError } from "@/lib/errors/user-error";
import { formResult, type FormError } from "@/lib/errors/form-result";
import { commitPartidaProgress } from "@/lib/progress/apply";

export async function updatePartidaProgress(formData: FormData) {
  const user = await requireFreshSession();

  const partidaId = String(formData.get("partidaId"));
  const progressPct = parseProgressPct(formData.get("progressPct"));
  if (progressPct === null) throw new UserError("progressRequired");
  // Lifecycle invariant (WS8): manual progress writes cap at 99 — reaching 100
  // requires Conclude (see actions/lifecycle.ts). parseProgressPct itself stays
  // 0-100 because historical registro data may carry a 100.
  if (progressPct > 99) {
    throw new UserError("progressManualCap");
  }

  const partida = await prisma.partida.findFirst({
    where: { id: partidaId, deletedAt: null, project: projectAccessWhere({ id: user.id, companyId: user.companyId, role: user.role }) },
    select: { id: true, projectId: true, completedAt: true },
  });
  if (!partida) throw new Error("Forbidden");
  if (partida.completedAt) {
    throw new UserError("progressConcluded");
  }
  await requireProjectStructureAccess({ id: user.id, companyId: user.companyId, role: user.role }, partida.projectId);

  // The lock, the guarded percent, and the sealed registro commit together.
  // Saving the value the partida already has writes no row.
  const committed = await commitPartidaProgress(partida.id, user.id, progressPct);
  if (!committed.changed) return;
  revalidatePath(`/app/projects/${partida.projectId}`);
  revalidatePath(`/app/projects/${partida.projectId}/analitica`);
  revalidatePath(`/app/partidas/${partida.id}`);
  revalidatePath("/app");
  revalidatePath("/app/obras");
}

/** Panel form. The bare PartidaProgressForm keeps the throw. */
export async function updatePartidaProgressForm(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
  return formResult("updatePartidaProgress", () => updatePartidaProgress(formData));
}
