import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { getDict } from "@/i18n/server";
import { loadProject } from "@/lib/project/load";
import { requestListLabels } from "@/lib/project/request-list-labels";
import { loadChangeRequestRows } from "@/lib/project/request-rows";
import { CambiosList } from "@/components/cambios-list";
import type { Role } from "@prisma/client";

export default async function SolicitudesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  const sessionUser = session!.user as { id: string; companyId: string; role: Role };
  const { lang, t } = await getDict();

  // Same 404 for a missing id and another tenant's id.
  const project = await loadProject(id, sessionUser.id, sessionUser.companyId, sessionUser.role);
  if (!project) notFound();

  const changeRows = await loadChangeRequestRows({ projectId: id }, sessionUser.companyId);

  return (
    <div className="tab-stage">
      <CambiosList
        projectId={project.id}
        rows={changeRows}
        partidas={project.segments.map((s) => ({ id: s.id, name: s.name }))}
        lang={lang}
        nowMs={Date.now()}
        t={requestListLabels(t)}
      />
    </div>
  );
}
