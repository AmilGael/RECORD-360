import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireFreshSession } from "@/lib/auth/session";
import { getDict } from "@/i18n/server";
import { loadProject } from "@/lib/project/load";
import { listSupervisions } from "@/lib/supervision/query";
import { SUPERVISION_CREATE_ROLES } from "@/lib/supervision/limits";
import { APP_TIME_ZONE } from "@/lib/time/zone";
import { SupervisionDraftNote } from "@/components/supervision-draft-note";

export default async function SupervisionesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const { id } = await params;
  const { page } = await searchParams;
  const sessionUser = await requireFreshSession().catch(() => redirect("/login"));
  const { lang, t } = await getDict();
  const project = await loadProject(id, sessionUser.id, sessionUser.companyId, sessionUser.role);
  if (!project) notFound();

  const requested = Math.max(1, parseInt(page ?? "1", 10) || 1);
  const list = await listSupervisions(sessionUser, id, requested);
  const canCreate = SUPERVISION_CREATE_ROLES.includes(sessionUser.role);
  const S = t.supervision;
  const dateOf = (value: Date) =>
    new Intl.DateTimeFormat(lang === "es" ? "es-DO" : "en-US", {
      timeZone: APP_TIME_ZONE,
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(value);

  return (
    <div className="tab-stage">
      <header className="page-head">
        <div className="page-head-copy">
          <h1 className="h-lg">{S.back}</h1>
        </div>
        {canCreate && (
          <Link className="btn btn-ink" href={`/app/projects/${id}/supervisiones/new`}>{S.new}</Link>
        )}
      </header>

      <SupervisionDraftNote
        projectId={id}
        userId={sessionUser.id}
        labels={{
          pending: S.pending,
          errorSignature: S.errorSignature,
          errorGeneric: S.errorGeneric,
          signatureLink: S.signatureLink,
        }}
      />

      {list.rows.length === 0 ? (
        <div className="card">
          <p className="m-0">{S.empty}</p>
          <p className="m-0 text-[var(--steel)]">{S.emptyHint}</p>
        </div>
      ) : (
        <ul className="supervision-list">
          {list.rows.map((row) => (
            <li key={row.id}>
              <Link className="card supervision-row" href={`/app/projects/${id}/supervisiones/${row.id}`}>
                <strong>{S.title.replace("{date}", dateOf(row.startedAt))}</strong>
                <span>{row.authorName}</span>
                <span>
                  {S.counts
                    .replace("{low}", String(row.counts.LOW))
                    .replace("{medium}", String(row.counts.MEDIUM))
                    .replace("{critical}", String(row.counts.CRITICAL))}
                </span>
                <span>{S.photos.replace("{count}", String(row.photos))}</span>
                <span>{row.read ? S.read : S.unread}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {list.totalPages > 1 && (
        <nav className="flex gap-2" aria-label={S.back}>
          {list.hasNewer && <Link className="btn btn-ghost" href={`/app/projects/${id}/supervisiones?page=${list.page - 1}`}>{S.newer}</Link>}
          {list.hasOlder && <Link className="btn btn-ghost" href={`/app/projects/${id}/supervisiones?page=${list.page + 1}`}>{S.older}</Link>}
        </nav>
      )}
    </div>
  );
}
