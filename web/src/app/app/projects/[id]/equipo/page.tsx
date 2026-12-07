import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { getDict } from "@/i18n/server";
import { hasCompanyWideAccess } from "@/lib/authz/projects";
import { loadProject } from "@/lib/project/load";
import { registrationQrDataUrl } from "@/lib/project/qr";
import { updateProjectCoverForm } from "@/app/actions/admin";
import { EquipoCodeCard } from "@/components/equipo-code-card";
import { FileField } from "@/components/file-field";
import { InlineActionForm } from "@/components/inline-action-form";
import { ProjectAssignmentsPanel } from "@/components/project-assignments-panel";
import { ProjectCover } from "@/components/project-cover";
import type { Role } from "@prisma/client";

/** The Equipo tab: who works on the obra, plus the obra's own settings. */
export default async function EquipoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  const sessionUser = session!.user as { id: string; companyId: string; role: Role };
  const isAdmin = hasCompanyWideAccess(sessionUser.role);
  const isOwner = sessionUser.role === "ADMIN";
  const { t } = await getDict();
  const P = t.project;

  // Same 404 for a missing id and another tenant's id.
  const project = await loadProject(id, sessionUser.id, sessionUser.companyId, sessionUser.role);
  if (!project) notFound();

  const assignedUserIds = new Set(project.assignments.map((a) => a.userId));
  const companyUsers = isAdmin
    ? await prisma.user.findMany({
        where: { companyId: sessionUser.companyId, role: { in: ["SUPERVISOR", "RESIDENT"] }, disabledAt: null },
        orderBy: [{ role: "asc" }, { name: "asc" }],
        select: { id: true, name: true, email: true, role: true },
      })
    : [];
  const assignableUsers = companyUsers.filter((u) => !assignedUserIds.has(u.id));
  const qr = await registrationQrDataUrl(project.registrationCode, 160);

  return (
    <div className="team-tab">
      <div className="team-tab-col">
        <ProjectAssignmentsPanel
          projectId={project.id}
          assignments={project.assignments}
          users={assignableUsers}
          canManage={isAdmin}
          t={{
            title: P.assignmentsTitle,
            supervisor: P.supervisor,
            resident: P.resident,
            noAssigned: P.noAssigned,
            assign: P.assign,
            remove: P.remove,
            removeTitle: P.removeTitle,
            removeBody: P.removeBody,
            removeCancel: P.removeCancel,
            chooseUser: P.chooseUser,
            allAssigned: t.ui.allAssigned,
            searchPlaceholder: t.ui.searchTeamPlaceholder,
            noResults: t.ui.noResults,
          }}
        />
      </div>

      <div className="team-tab-col">
        <section className="card team-section">
          <h2 className="kicker">{P.siteDetails}</h2>
          <dl className="team-details">
            <dt>{P.company}</dt>
            <dd>{project.company.name}</dd>
            {project.ownerName && (
              <>
                <dt>{t.projectFields.owner}</dt>
                <dd>{project.ownerName}</dd>
              </>
            )}
            {project.description && (
              <>
                <dt>{t.projectFields.generalDescription}</dt>
                <dd>{project.description}</dd>
              </>
            )}
          </dl>
        </section>

        <section className="card team-section" id="portada">
          <h2 className="kicker">{P.coverTitle}</h2>
          <ProjectCover coverImageKey={project.coverImageKey} name={project.name} variant="hero" />
          <p className="text-xs text-[var(--steel)] m-0">{t.ui.coverHint}</p>
          {isOwner && (
            <InlineActionForm action={updateProjectCoverForm}>
              <input type="hidden" name="projectId" value={project.id} />
              <FileField
                name="cover"
                required
                requiredMessage={t.serverErrors.fileRequired}
                accept="image/jpeg,image/png,image/webp"
                label={P.changeCover}
                submitOnChange
              />
            </InlineActionForm>
          )}
        </section>

        <section className="card team-section" id="codigo">
          <h2 className="kicker">{P.registrationCode}</h2>
          <EquipoCodeCard
            code={project.registrationCode}
            qrDataUrl={qr}
            qrAlt={`${P.qrMenu}: ${project.registrationCode}`}
            t={{
              copyCode: t.ui.copyCode,
              copied: t.ui.copied,
              downloadQr: t.ui.downloadQr,
              qrHint: t.ui.qrHint,
            }}
          />
        </section>
      </div>
    </div>
  );
}
