import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireFreshSession } from "@/lib/auth/session";
import { getDict } from "@/i18n/server";
import { loadProject } from "@/lib/project/load";
import { formatTimestamp } from "@/lib/format/datetime";
import { loadSupervisionDetail } from "@/lib/supervision/query";
import { APP_TIME_ZONE } from "@/lib/time/zone";
import { SupervisionDetail } from "@/components/supervision-detail";

export default async function SupervisionDetailPage({
  params,
}: {
  params: Promise<{ id: string; supervisionId: string }>;
}) {
  const { id, supervisionId } = await params;
  const sessionUser = await requireFreshSession().catch(() => redirect("/login"));
  const { lang, t } = await getDict();
  const project = await loadProject(id, sessionUser.id, sessionUser.companyId, sessionUser.role);
  if (!project) notFound();
  const supervision = await loadSupervisionDetail(supervisionId);
  if (!supervision || supervision.projectId !== project.id) notFound();

  const S = t.supervision;
  const priorityName = (priority: string) =>
    priority === "CRITICAL" ? S.priorityCritical : priority === "MEDIUM" ? S.priorityMedium : S.priorityLow;
  const date = new Intl.DateTimeFormat(lang === "es" ? "es-DO" : "en-US", {
    timeZone: APP_TIME_ZONE,
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(supervision.startedAt);

  return (
    <div className="tab-stage">
      <header className="page-head">
        <div className="page-head-copy">
          <p className="m-0"><Link href={`/app/projects/${id}/supervisiones`}>{S.back}</Link></p>
          <h1 className="h-lg">{S.title.replace("{date}", date)}</h1>
          <p className="m-0">{supervision.authorName}</p>
        </div>
      </header>
      <SupervisionDetail
        supervisionId={supervision.id}
        observations={supervision.observations.map((observation) => ({
          id: observation.id,
          title: `${observation.position + 1}. ${observation.segmentName ?? t.project.ungrouped} · ${priorityName(observation.priority)}`,
          description: observation.description,
          photos: observation.photos.map((photo) => ({ id: photo.id, url: photo.url })),
        }))}
        replies={supervision.replies.map((reply) => ({
          id: reply.id,
          author: reply.authorName,
          when: formatTimestamp(reply.serverCreatedAt, lang),
          text: reply.text,
        }))}
        readers={supervision.reads.map((read) => ({
          id: read.userId,
          name: read.user.name,
          when: formatTimestamp(read.readAt, lang),
        }))}
        labels={{
          readBy: S.readBy,
          replies: S.replies,
          replyPlaceholder: S.replyPlaceholder,
          replySend: S.replySend,
          noReplies: S.noReplies,
          enlarge: S.enlarge,
          closePhoto: S.closePhoto,
          download: S.download,
          downloadError: t.serverErrors.generic,
          pdfHref: `/api/supervisiones/${supervision.id}/pdf`,
        }}
      />
    </div>
  );
}
