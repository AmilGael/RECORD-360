import { auth } from "@/auth";
import Link from "next/link";
import type { NotificationSeverity, Role } from "@prisma/client";
import { getDict } from "@/i18n/server";
import { projectAccessWhere } from "@/lib/authz/projects";
import { pageWindow } from "@/lib/feed/paginate";
import { loadPendingItems, type PendingItem, type PendingKind } from "@/lib/notifications/pending";
import { formatDueDate } from "@/lib/partida/due-date";
import { SeverityMarker } from "@/components/severity-marker";
import { PendingList } from "@/components/pending-list";
import { FiltersSheet } from "@/components/filters-sheet";
import { EmptyState } from "@/components/empty-state";
import { BackButton } from "@/components/back-button";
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
    sp.severity && (SEVERITIES as readonly string[]).includes(sp.severity) ? (sp.severity as NotificationSeverity) : undefined;
  const onlyOverdue = sp.due === "overdue";
  const rawPage = parseInt(sp.page ?? "1", 10);
  const hasActiveFilters = Boolean(kind || projectId || severity || onlyOverdue);

  const [items, projects] = await Promise.all([
    loadPendingItems(sessionUser, { kind, projectId, severity, onlyOverdue }),
    prisma.project.findMany({ where: projectAccessWhere(sessionUser), select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  const total = items.length;
  const pagination = pageWindow(total, isNaN(rawPage) ? 1 : rawPage, PAGE_SIZE);
  const pageItems = items.slice(pagination.skip, pagination.skip + PAGE_SIZE);

  const typeLabels: Record<PendingKind, string> = {
    request: P.typeRequest, alert: P.typeAlert, reminder: P.typeReminder, partida: P.typePartida, signature: P.typeSignature,
  };
  const linkLabels: Record<PendingKind, string> = {
    request: P.viewRequest, alert: P.viewRequest, reminder: P.resolve, partida: P.viewPartida, signature: t.signatures.sign,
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
    <div className="reveal" style={{ maxWidth: 720, margin: "0 auto" }}>
      <BackButton fallbackHref="/app" labels={{ label: t.nav.back, aria: t.nav.backAria }} />
      <p className="kicker">{P.title.toUpperCase()}</p>
      <h1 className="h-lg" style={{ fontSize: "clamp(1.9rem, 4vw, 2.7rem)", margin: "10px 0 20px" }}>{P.title}</h1>

      <FiltersSheet title={P.sheetTitle}>
        <form action="/app/pending">
          <label className="form-group" style={{ margin: 0 }}>
            <span className="form-label">{P.filterTypeLabel}</span>
            <select name="kind" defaultValue={sp.kind ?? ""} className="input">
              <option value="">{P.filterTypeAll}</option>
              <option value="request">{P.typeRequest}</option>
              <option value="alert">{P.typeAlert}</option>
              <option value="reminder">{P.typeReminder}</option>
              <option value="partida">{P.typePartida}</option>
              <option value="signature">{P.typeSignature}</option>
            </select>
          </label>
          <label className="form-group" style={{ margin: 0 }}>
            <span className="form-label">{P.filterProjectLabel}</span>
            <select name="projectId" defaultValue={sp.projectId ?? ""} className="input">
              <option value="">{P.filterProjectAll}</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>
          <label className="form-group" style={{ margin: 0 }}>
            <span className="form-label">{P.filterSeverityLabel}</span>
            <select name="severity" defaultValue={sp.severity ?? ""} className="input">
              <option value="">{P.filterSeverityAll}</option>
              <option value="IMPORTANT">{t.severity.important}</option>
              <option value="CRITICAL">{t.severity.critical}</option>
            </select>
          </label>
          <label className="form-group" style={{ margin: 0 }}>
            <span className="form-label">{P.filterDueLabel}</span>
            <select name="due" defaultValue={sp.due ?? ""} className="input">
              <option value="">{P.filterDueAll}</option>
              <option value="overdue">{P.filterDueOverdue}</option>
            </select>
          </label>
          <button type="submit" className="btn btn-ghost" style={{ fontSize: "0.82rem" }}>{P.apply}</button>
          {hasActiveFilters && total > 0 && (
            <Link href="/app/pending" className="btn btn-ghost" style={{ fontSize: "0.82rem" }}>{P.clear}</Link>
          )}
        </form>
      </FiltersSheet>

      <PendingList
        empty={
          hasActiveFilters
            ? <EmptyState title={P.noResults} hint={P.noResultsHint} action={{ href: "/app/pending", label: P.clear }} />
            : <EmptyState title={P.empty} hint={P.emptyHint} action={{ href: "/app", label: P.emptyAction }} />
        }
        labels={{ resolve: P.resolve, resolveError: P.resolveError }}
        rows={pageItems.map((item) => ({
          id: item.id,
          action:
            item.kind === "reminder"
              ? { kind: "resolve" as const, registroId: item.id.slice("rem:".length) }
              : { kind: "link" as const, href: item.deepLink, label: linkLabels[item.kind] },
          content: (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <Link href={item.deepLink} className="row-link">{item.title || P.noText}</Link>
                <SeverityMarker severity={item.severity} t={t.severity} />
                <span className={`pending-status${item.overdue ? " is-overdue" : ""}`}>
                  {item.overdue ? P.overdue : P.open}
                </span>
              </div>
              <p className="text-steel" style={{ margin: "3px 0 0", fontSize: "0.76rem" }}>
                {typeLabels[item.kind]} · {item.projectName}
                {item.partidaName ? ` · ${item.partidaName}` : ""}
                {` · ${dueText(item)}`}
                {item.authorName ? ` · ${P.authorLabel}: ${item.authorName}` : ""}
              </p>
            </>
          ),
        }))}
      />

      {total > 0 && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            marginTop: 24,
            paddingTop: 16,
            borderTop: "1px solid var(--line)",
            flexWrap: "wrap",
          }}
        >
          {pagination.hasNewer ? (
            <Link href={pageHref(pagination.page - 1)} className="btn btn-ghost" style={{ fontSize: "0.82rem", padding: "0.42rem 0.9rem" }}>
              {t.pager.newer}
            </Link>
          ) : (
            <span style={{ minWidth: 80 }} />
          )}
          <span className="kicker" style={{ color: "var(--steel)" }}>
            {t.pager.pageLabel} {pagination.page} {t.pager.ofLabel} {pagination.totalPages}
          </span>
          {pagination.hasOlder ? (
            <Link href={pageHref(pagination.page + 1)} className="btn btn-ghost" style={{ fontSize: "0.82rem", padding: "0.42rem 0.9rem" }}>
              {t.pager.older}
            </Link>
          ) : (
            <span style={{ minWidth: 80 }} />
          )}
        </div>
      )}
    </div>
  );
}
