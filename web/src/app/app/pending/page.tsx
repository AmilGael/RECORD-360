import { auth } from "@/auth";
import Link from "next/link";
import type { NotificationSeverity, Role } from "@prisma/client";
import { getDict } from "@/i18n/server";
import { projectAccessWhere } from "@/lib/authz/projects";
import { pageWindow } from "@/lib/feed/paginate";
import { loadPendingItems, type PendingItem, type PendingKind } from "@/lib/notifications/pending";
import { formatDueDate } from "@/lib/partida/due-date";
import { BackButton } from "@/components/back-button";
import { EmptyState } from "@/components/empty-state";
import { FiltersSheet } from "@/components/filters-sheet";
import { CheckCircle, Filter } from "@/components/icons";
import { AutoSubmitSelect } from "@/components/pending-filters";
import { PendingList } from "@/components/pending-list";
import { SeverityMarker } from "@/components/severity-marker";
import { formatRecordTime } from "@/lib/format/datetime";
import { prisma } from "@/lib/db";

const SEVERITIES = ["IMPORTANT", "CRITICAL"] as const;
const PAGE_SIZE = 25;
const PENDING_KINDS: readonly PendingKind[] = ["request", "alert", "reminder", "partida", "signature"];

type SearchParams = { kind?: string; projectId?: string; severity?: string; due?: string; page?: string };

export default async function PendingPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const session = await auth();
  const u = session?.user as { id?: string; companyId?: string; role?: Role } | undefined;
  if (!u?.id || !u.companyId || !u.role) return null;
  const sessionUser = { id: u.id, companyId: u.companyId, role: u.role };

  const { lang, t } = await getDict();
  const P = t.pendingWork;

  const sp = await searchParams;
  const kind: PendingKind | undefined = PENDING_KINDS.find((k) => k === sp.kind);
  const projectId = sp.projectId || undefined;
  const severity: NotificationSeverity | undefined =
    sp.severity && (SEVERITIES as readonly string[]).includes(sp.severity)
      ? (sp.severity as NotificationSeverity)
      : undefined;
  const onlyOverdue = sp.due === "overdue";
  const rawPage = parseInt(sp.page ?? "1", 10);
  const hasActiveFilters = Boolean(kind || projectId || severity || onlyOverdue);

  const [items, projects] = await Promise.all([
    loadPendingItems(sessionUser, { kind, projectId, severity, onlyOverdue }),
    prisma.project.findMany({
      where: projectAccessWhere(sessionUser),
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const total = items.length;
  const pagination = pageWindow(total, isNaN(rawPage) ? 1 : rawPage, PAGE_SIZE);
  const pageItems = items.slice(pagination.skip, pagination.skip + PAGE_SIZE);

  const typeLabels: Record<PendingKind, string> = {
    request: P.typeRequest,
    alert: P.typeAlert,
    reminder: P.typeReminder,
    partida: P.typePartida,
    signature: P.typeSignature,
  };
  const linkLabels: Record<PendingKind, string> = {
    request: P.viewRequest,
    alert: P.viewRequest,
    reminder: P.resolve,
    partida: P.viewPartida,
    signature: t.signatures.sign,
  };
  const dueText = (item: PendingItem) => {
    if (item.concludedAt) return `${t.lifecycle.concludedOn}: ${formatRecordTime(item.concludedAt, lang)}`;
    if (item.dueDate) return `${P.dueLabel}: ${formatDueDate(item.dueDate, lang)}`;
    return item.dueAt ? `${P.dueLabel}: ${formatRecordTime(item.dueAt, lang)}` : P.noDueDate;
  };

  function pageHref(page: number) {
    const params = new URLSearchParams();
    if (sp.kind) params.set("kind", sp.kind);
    if (sp.projectId) params.set("projectId", sp.projectId);
    if (sp.severity) params.set("severity", sp.severity);
    if (sp.due) params.set("due", sp.due);
    if (page > 1) params.set("page", String(page));
    const s = params.toString();
    return s ? `/app/pending?${s}` : "/app/pending";
  }

  return (
    <div className="reveal page-narrow">
      <BackButton fallbackHref="/app" labels={{ label: t.nav.back, aria: t.nav.backAria }} />

      <header className="page-head">
        <div className="page-head-copy">
          <p className="kicker m-0">{t.ui.pendingKicker}</p>
          <div className="page-head-title">
            <h1 className="h-lg">{P.title}</h1>
            <span className="page-count-pill">{total}</span>
          </div>
        </div>
      </header>

      <FiltersSheet title={P.sheetTitle}>
        <form action="/app/pending" className="filter-bar">
          <div className="filter-field">
            <span className="form-label">{P.filterTypeLabel}</span>
            <AutoSubmitSelect
              key={`kind-${sp.kind ?? ""}`}
              name="kind"
              defaultValue={sp.kind ?? ""}
              ariaLabel={P.filterTypeLabel}
              options={[
                { value: "", label: P.filterTypeAll },
                { value: "request", label: P.typeRequest },
                { value: "alert", label: P.typeAlert },
                { value: "reminder", label: P.typeReminder },
                { value: "partida", label: P.typePartida },
                { value: "signature", label: P.typeSignature },
              ]}
            />
          </div>

          <div className="filter-field">
            <span className="form-label">{P.filterProjectLabel}</span>
            <AutoSubmitSelect
              key={`project-${sp.projectId ?? ""}`}
              name="projectId"
              defaultValue={sp.projectId ?? ""}
              ariaLabel={P.filterProjectLabel}
              searchable={projects.length > 6}
              searchPlaceholder={t.dash.search}
              emptyText={t.ui.noResults}
              options={[
                { value: "", label: P.filterProjectAll },
                ...projects.map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
          </div>

          <div className="filter-field">
            <span className="form-label">{P.filterSeverityLabel}</span>
            <AutoSubmitSelect
              key={`severity-${sp.severity ?? ""}`}
              name="severity"
              defaultValue={sp.severity ?? ""}
              ariaLabel={P.filterSeverityLabel}
              options={[
                { value: "", label: P.filterSeverityAll },
                { value: "IMPORTANT", label: t.severity.important },
                { value: "CRITICAL", label: t.severity.critical },
              ]}
            />
          </div>

          <div className="filter-field">
            <span className="form-label">{P.filterDueLabel}</span>
            <AutoSubmitSelect
              key={`due-${sp.due ?? ""}`}
              name="due"
              defaultValue={sp.due ?? ""}
              ariaLabel={P.filterDueLabel}
              options={[
                { value: "", label: P.filterDueAll },
                { value: "overdue", label: P.filterDueOverdue },
              ]}
            />
          </div>

          <div className="filter-actions">
            <button type="submit" className="btn btn-ghost btn-sm">
              <Filter size={13} />
              <span>{P.apply}</span>
            </button>
            {hasActiveFilters && (
              <Link href="/app/pending" className="btn btn-ghost btn-sm">
                {P.clear}
              </Link>
            )}
          </div>
        </form>
      </FiltersSheet>

      <PendingList
        empty={
          hasActiveFilters ? (
            <EmptyState
              icon={<Filter size={18} />}
              title={P.noResults}
              hint={P.noResultsHint}
              action={{ href: "/app/pending", label: P.clear }}
            />
          ) : (
            <EmptyState
              icon={<CheckCircle size={18} />}
              title={P.empty}
              hint={P.emptyHint}
              action={{ href: "/app/obras", label: P.emptyAction }}
            />
          )
        }
        labels={{
          resolve: P.resolve,
          resolveError: P.resolveError,
          resolvedToast: t.severity.success,
        }}
        rows={pageItems.map((item) => ({
          id: item.id,
          action:
            item.kind === "reminder"
              ? { kind: "resolve" as const, registroId: item.id.slice("rem:".length) }
              : {
                  kind: "link" as const,
                  href: item.deepLink,
                  label: linkLabels[item.kind],
                  primary: item.kind === "signature",
                },
          content: (
            <>
              <div className="inbox-row-head">
                <Link href={item.deepLink} className="row-link">
                  {item.title || P.noText}
                </Link>
                <SeverityMarker severity={item.severity} t={t.severity} />
                <span className={`pending-status${item.overdue ? " is-overdue" : ""}`}>
                  {item.overdue ? P.overdue : P.open}
                </span>
              </div>
              <div className="inbox-row-meta">
                <span>{typeLabels[item.kind]}</span>
                <span>{" · "}</span>
                <span>{item.projectName}</span>
                {item.partidaName && (
                  <>
                    <span>{" · "}</span>
                    <span>{item.partidaName}</span>
                  </>
                )}
                <span>{" · "}</span>
                <span>{dueText(item)}</span>
                {item.authorName && (
                  <>
                    <span>{" · "}</span>
                    <span>
                      {P.authorLabel}: {item.authorName}
                    </span>
                  </>
                )}
              </div>
            </>
          ),
        }))}
      />

      {total > 0 && (
        <nav className="notif-pager" aria-label={P.title}>
          {pagination.hasNewer ? (
            <Link href={pageHref(pagination.page - 1)} className="btn btn-ghost btn-sm">
              {t.pager.newer}
            </Link>
          ) : (
            <span className="notif-pager-spacer" />
          )}
          <span className="kicker text-steel">
            {t.pager.pageLabel} {pagination.page} {t.pager.ofLabel} {pagination.totalPages}
          </span>
          {pagination.hasOlder ? (
            <Link href={pageHref(pagination.page + 1)} className="btn btn-ghost btn-sm">
              {t.pager.older}
            </Link>
          ) : (
            <span className="notif-pager-spacer" />
          )}
        </nav>
      )}
    </div>
  );
}
