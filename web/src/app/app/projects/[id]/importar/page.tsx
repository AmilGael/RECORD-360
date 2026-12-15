import { notFound, redirect } from "next/navigation";
import { requireFreshSession } from "@/lib/auth/session";
import { canManageProjectStructure } from "@/lib/authz/projects";
import { getDict } from "@/i18n/server";
import { prisma } from "@/lib/db";
import { budgetUndoBlock } from "@/app/actions/budget-import";
import { BudgetImportWizard } from "@/components/budget-import-wizard";

export default async function ImportBudgetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireFreshSession().catch((error: unknown) => {
    if (error instanceof Error && error.message === "Forbidden") notFound();
    redirect("/login");
  });
  const allowed = await canManageProjectStructure(
    { id: user.id, companyId: user.companyId, role: user.role },
    id,
  );
  if (!allowed) notFound();

  const project = await prisma.project.findFirst({
    where: { id, companyId: user.companyId },
    select: { id: true, segments: { select: { id: true, name: true, closedAt: true }, orderBy: { position: "asc" } } },
  });
  if (!project) notFound();

  const latest = user.role === "ADMIN"
    ? await prisma.budgetImport.findFirst({
      where: { projectId: id },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    })
    : null;
  const reason = latest ? await budgetUndoBlock(latest.id, user.companyId) : null;
  const { t } = await getDict();
  const errors = t.serverErrors;

  return (
    <BudgetImportWizard
      projectId={project.id}
      segments={project.segments.map((segment) => ({
        id: segment.id,
        name: segment.name,
        closedAt: segment.closedAt?.toISOString() ?? null,
      }))}
      undo={latest ? { importId: latest.id, reason: reason && reason !== "missing" ? reason : null } : null}
      t={t.budget}
      errors={{
        generic: errors.generic,
        unauthorized: errors.unauthorized,
        uploadFailed: errors.uploadFailed,
        blockClosedCreate: errors.blockClosedCreate,
        budgetFileTooBig: errors.budgetFileTooBig,
        budgetFileType: errors.budgetFileType,
        budgetPassword: errors.budgetPassword,
        budgetDuplicate: errors.budgetDuplicate,
        budgetTooManyLines: errors.budgetTooManyLines,
        budgetClosedBlock: errors.budgetClosedBlock,
        budgetUndoRegistros: errors.budgetUndoRegistros,
        budgetUndoSignatures: errors.budgetUndoSignatures,
        budgetUndoRequests: errors.budgetUndoRequests,
        budgetUndoSupervision: errors.budgetUndoSupervision,
        budgetLineInvalid: errors.budgetLineInvalid,
        budgetEmptyName: errors.budgetEmptyName,
        budgetNotFound: errors.budgetNotFound,
      }}
    />
  );
}
