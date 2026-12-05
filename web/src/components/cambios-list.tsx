import Link from "next/link";
import type { ChangeStatus, RequestKind, RequestSeverity } from "@prisma/client";
import { formatDate, formatTimestamp } from "@/lib/format/datetime";
import { dictionaries, type Lang } from "@/i18n/dictionaries";
import type { CambiosCreate } from "@/components/cambios-create";
import { CambiosCreateSheet } from "@/components/cambios-create-sheet";
import { EmptyState } from "@/components/empty-state";
import { SealChip } from "@/components/seal-chip";
import { requestHoldLine } from "@/lib/project/request-hold";
import { projectTabHref } from "@/lib/project/tabs";
import type { RequestLink } from "@/lib/project/request-rows";

type Row = {
  id: string; code: string; title: string; status: ChangeStatus;
  kind: RequestKind; severity: RequestSeverity;
  createdAt: Date;
  seal: string | null; segmentCount: number;
  reminderDueAt: Date | null;
  resolverName: string | null;
  segments: RequestLink[];
  partidas: RequestLink[];
};
type ListT = {
  empty: string; emptyHint: string; states: Record<ChangeStatus, string>; close: string;
  holdOpen: string; holdResolved: string; holdResolvedUnknown: string;
  holdDeadline: string; holdNoDeadline: string; seal: string;
} & React.ComponentProps<typeof CambiosCreate>["t"];

const dotClass: Record<ChangeStatus, string> = { OPEN: "open", INTEGRATED: "merged", REJECTED: "rej" };
const severityClass: Record<RequestSeverity, string> = { IMPORTANT: "is-important", CRITICAL: "is-critical" };

export function CambiosList({
  projectId, rows, partidas, fixedSegment, lang, t,
}: {
  projectId: string;
  rows: Row[];
  partidas: { id: string; name: string }[];
  fixedSegment?: { id: string; name: string };
  lang: Lang;
  t: ListT;
}) {
  const kindLabel = (k: RequestKind) => (k === "ALERT" ? t.kindAlert : t.kindChange);
  const severityLabel = (s: RequestSeverity) => (s === "CRITICAL" ? t.severityCritical : t.severityImportant);
  const create = (
    <CambiosCreateSheet
      projectId={projectId}
      segments={partidas}
      fixedSegment={fixedSegment}
      t={t}
      lang={lang}
      futureMessage={dictionaries[lang].serverErrors.reminderFuture}
      closeLabel={t.close}
    />
  );
  return (
    <div>
      {/* The form opens in the side sheet; the list stays on the page under its button. */}
      {rows.length > 0 && create}
      <div className="repo-list">
        {rows.length === 0 && <EmptyState title={t.empty} hint={t.emptyHint} action={create} />}
        {rows.map((r) => {
          const hold = requestHoldLine(
            {
              status: r.status,
              resolverName: r.resolverName,
              deadlineText: r.reminderDueAt ? formatDate(r.reminderDueAt, lang) : null,
            },
            {
              open: t.holdOpen,
              resolvedBy: t.holdResolved,
              resolvedUnknown: t.holdResolvedUnknown,
              deadline: t.holdDeadline,
              noDeadline: t.holdNoDeadline,
            },
          );
          return (
            <article key={r.id} className="cr-row">
              <span className={`pdot ${dotClass[r.status]}`} aria-hidden="true" />
              <span className="cr-main">
                <Link href={`/app/projects/${projectId}/cambios/${r.id}`} className="cr-title">
                  {r.code} · {r.title} <span className={`severity-chip ${severityClass[r.severity]}`}>{severityLabel(r.severity)}</span>
                </Link>
                <span className="cr-meta">{kindLabel(r.kind)} · {r.segmentCount} · {t.states[r.status]} · {formatTimestamp(r.createdAt, lang)}</span>
                {r.seal && <SealChip app label={t.seal} hash={r.seal} />}
                <span className="cr-hold">{hold}</span>
                {(r.segments.length > 0 || r.partidas.length > 0) && (
                  <span className="cr-links">
                    {r.segments.map((s) => (
                      <Link key={s.id} href={projectTabHref(projectId, "partidas", { block: s.id })}>{s.name}</Link>
                    ))}
                    {r.partidas.map((p) => (
                      <Link key={p.id} href={`/app/partidas/${p.id}`}>{p.name}</Link>
                    ))}
                  </span>
                )}
              </span>
            </article>
          );
        })}
      </div>
    </div>
  );
}
