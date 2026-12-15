import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireFreshSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { getDict } from "@/i18n/server";
import { loadProject } from "@/lib/project/load";
import { SUPERVISION_CREATE_ROLES } from "@/lib/supervision/limits";
import { SupervisionCapture } from "@/components/supervision-capture";

export default async function NewSupervisionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sessionUser = await requireFreshSession().catch(() => redirect("/login"));
  const { t } = await getDict();
  if (!SUPERVISION_CREATE_ROLES.includes(sessionUser.role)) redirect(`/app/projects/${id}/supervisiones`);
  const project = await loadProject(id, sessionUser.id, sessionUser.companyId, sessionUser.role);
  if (!project) notFound();

  const signature = await prisma.user.findUnique({
    where: { id: sessionUser.id },
    select: { signatureKey: true },
  });
  const S = t.supervision;

  return (
    <div className="tab-stage">
      <header className="page-head">
        <div className="page-head-copy">
          <h1 className="h-lg">{S.new}</h1>
        </div>
      </header>
      {!signature?.signatureKey ? (
        <div className="card">
          <p role="alert">{S.noSignature}</p>
          <Link href="/app/settings#firma">{S.signatureLink}</Link>
        </div>
      ) : (
        <SupervisionCapture
          projectId={project.id}
          userId={sessionUser.id}
          bloques={project.segments.map((segment) => ({ id: segment.id, name: segment.name, closed: segment.closedAt != null }))}
          labels={{
            priorityLow: S.priorityLow,
            priorityMedium: S.priorityMedium,
            priorityCritical: S.priorityCritical,
            priorityLabel: S.priorityLabel,
            area: S.area,
            closed: S.closed,
            ungrouped: t.project.ungrouped,
            description: S.description,
            descriptionRequired: t.serverErrors.supervisionDescriptionRequired,
            descriptionPlaceholder: S.descriptionPlaceholder,
            addAnother: S.addAnother,
            review: S.review,
            save: S.save,
            saving: S.saving,
            takePhoto: S.takePhoto,
            pickPhoto: S.pickPhoto,
            removePhoto: S.removePhoto,
            leftObservations: S.leftObservations,
            leftObservationPhotos: S.leftObservationPhotos,
            leftSupervisionPhotos: S.leftSupervisionPhotos,
            reviewTitle: S.reviewTitle,
            observation: S.observation,
            quota: S.quota,
            pending: S.pending,
            needPhoto: S.needPhoto,
            photos: S.photos,
            back: S.back,
          }}
        />
      )}
    </div>
  );
}
