import Link from "next/link";
import { closeSegmentForm, reopenSegmentForm } from "@/app/actions/lifecycle";
import { InlineActionForm } from "@/components/inline-action-form";
import { SubmitButton } from "@/components/submit-button";
import { DeleteSegmentButton } from "@/components/delete-segment-button";
import { BloqueLabel } from "@/components/bloque-label";
import { EmptyState } from "@/components/empty-state";
import { NewBloqueSheet } from "@/components/new-record-sheets";
import { OverflowMenu } from "@/components/overflow-menu";
import { UNGROUPED_FILTER } from "@/lib/project/partida-filter";

export type BloqueCard = { id: string; name: string; progress: number; count: number; deletable: boolean; closedAt: Date | string | null };

type T = {
  bloquesTitle: string; bloqueCard: string; openBloque: string; ungrouped: string;
  newSegment: string; addSegment: string; deleteBloque: string; deleteBloqueConfirm: string; yes: string; no: string;
  blockClosed: string; closeBlock: string; reopenBlock: string; moreActions: string;
  newBloque: string; add: string; close: string;
  emptyBlocks: string; emptyBlocksHint: string; emptyBlocksView: string;
  emptyBlocksViewerHint: string; emptyBlocksOther: string;
};

export function BloqueCards({ projectId, bloques, ungroupedCount, canEdit, isOwner, t }: {
  projectId: string;
  bloques: BloqueCard[];
  ungroupedCount: number;
  canEdit: boolean;
  isOwner: boolean;
  t: T;
}) {
  const sheetT = { newBloque: t.newBloque, newSegment: t.newSegment, add: t.add, close: t.close };
  const newBloque = <NewBloqueSheet projectId={projectId} t={sheetT} />;
  // A viewer cannot create one: send them to the loose partidas, or back out.
  const viewerAction = ungroupedCount > 0
    ? { href: `/app/projects/${projectId}?block=${UNGROUPED_FILTER}`, label: t.emptyBlocksView }
    : { href: "/app/obras", label: t.emptyBlocksOther };
  return (
    <section className="mt-4">
      <div className="kicker mb-2.5">{t.bloquesTitle}</div>
      {bloques.length === 0 && (
        <EmptyState
          title={t.emptyBlocks}
          hint={canEdit ? t.emptyBlocksHint : t.emptyBlocksViewerHint}
          action={canEdit ? <NewBloqueSheet projectId={projectId} t={sheetT} triggerClassName="btn btn-accent" /> : viewerAction}
        />
      )}
      {(bloques.length > 0 || ungroupedCount > 0) && (
        <div className="bloque-grid">
          {bloques.map((b) => {
            const isClosed = Boolean(b.closedAt);
            return (
              <div key={b.id} className="bloque-card">
                <Link href={`/app/projects/${projectId}?block=${b.id}`} className="no-underline text-inherit block">
                  <div className="mb-2">
                    <BloqueLabel name={b.name} closed={isClosed} closedLabel={t.blockClosed} />
                  </div>
                  <div className="mono tabular text-steel text-xs mb-2">
                    {b.count} {t.bloqueCard} · {b.progress}%
                  </div>
                  <div className="progress-track" aria-hidden="true">
                    <div className={`progress-fill${b.progress >= 100 ? " is-done" : ""}`} style={{ width: `${b.progress}%` }} />
                  </div>
                </Link>
                {/* Opening is the card's action; closing and deleting are admin upkeep, one menu away. */}
                <div className="bloque-card-actions">
                  <Link href={`/app/projects/${projectId}?block=${b.id}`} className="btn btn-ghost bloque-open">
                    {t.openBloque}
                  </Link>
                  {(canEdit || (isOwner && b.deletable)) && (
                    <OverflowMenu label={t.moreActions}>
                      {canEdit && (
                        <InlineActionForm action={isClosed ? reopenSegmentForm : closeSegmentForm}>
                          <input type="hidden" name="segmentId" value={b.id} />
                          <SubmitButton className="icon-action bloque-menu-item">
                            {isClosed ? t.reopenBlock : t.closeBlock}
                          </SubmitButton>
                        </InlineActionForm>
                      )}
                      {isOwner && b.deletable && (
                        <DeleteSegmentButton segmentId={b.id} t={{ deleteBloque: t.deleteBloque, deleteBloqueConfirm: t.deleteBloqueConfirm, yes: t.yes, no: t.no }} />
                      )}
                    </OverflowMenu>
                  )}
                </div>
              </div>
            );
          })}
          {ungroupedCount > 0 && (
            <div className="bloque-card">
              <Link href={`/app/projects/${projectId}?block=${UNGROUPED_FILTER}`} className="no-underline text-inherit block">
                <div className="mb-2">
                  <BloqueLabel name={t.ungrouped} />
                </div>
                <div className="mono tabular text-steel text-xs">{ungroupedCount} {t.bloqueCard}</div>
              </Link>
              <div className="bloque-card-actions">
                <Link href={`/app/projects/${projectId}?block=${UNGROUPED_FILTER}`} className="btn btn-ghost bloque-open">
                  {t.openBloque}
                </Link>
              </div>
            </div>
          )}
          {canEdit && bloques.length > 0 && newBloque}
        </div>
      )}
    </section>
  );
}
