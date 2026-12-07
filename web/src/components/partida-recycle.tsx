import type { Partida } from "@prisma/client";
import { formatTimestamp } from "@/lib/format/datetime";
import type { Lang } from "@/i18n/dictionaries";
import { restorePartidaForm, purgePartidaForm } from "@/app/actions/partida-crud";
import { SubmitButton } from "@/components/submit-button";
import { InlineActionForm } from "@/components/inline-action-form";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Trash } from "@/components/icons";

type RecycleT = {
  recycleTitle: string;
  restore: string;
  deleteForever: string;
  deletedBy: string;
  hasRecords: string;
  unknownName: string;
  cancel?: string;
  purgeConfirm?: string;
};
type DeletedRow = Partida & { _count: { registros: number } };

export function PartidaRecycle({
  rows, deleterMap, lang, canPurge, t,
}: {
  rows: DeletedRow[];
  deleterMap: Map<string, string>;
  lang: Lang;
  canPurge: boolean;
  t: RecycleT;
}) {
  if (rows.length === 0) return null;
  const cancelLabel = t.cancel ?? (lang === "en" ? "Cancel" : "Cancelar");
  const confirmBody = t.purgeConfirm ?? t.deleteForever;

  return (
    <section className="mt-6">
      <div className="kicker mb-2.5">{t.recycleTitle}</div>
      <div className="repo-list">
        {rows.map((p) => (
          <div key={p.id} className="archived-row">
            <span className="cr-main">
              <span className="cr-title text-steel">{p.name}</span>
              <span className="cr-meta">
                {t.deletedBy} {p.deletedById ? (deleterMap.get(p.deletedById) ?? t.unknownName) : t.unknownName}
                {p.deletedAt ? ` · ${formatTimestamp(p.deletedAt, lang)}` : ""}
              </span>
            </span>
            <span className="archived-row-actions">
              <InlineActionForm action={restorePartidaForm} className="inline-confirm">
                <input type="hidden" name="partidaId" value={p.id} />
                <SubmitButton className="btn btn-ghost btn-sm">{t.restore}</SubmitButton>
              </InlineActionForm>
              {canPurge && p._count.registros === 0 ? (
                <ConfirmDialog
                  action={purgePartidaForm}
                  fields={{ partidaId: p.id }}
                  trigger={
                    <>
                      <Trash size={14} />
                      {t.deleteForever}
                    </>
                  }
                  triggerClassName="btn btn-danger-soft btn-sm"
                  title={`${t.deleteForever}: ${p.name}`}
                  body={confirmBody}
                  confirmLabel={t.deleteForever}
                  cancelLabel={cancelLabel}
                  variant="danger"
                />
              ) : p._count.registros > 0 ? (
                <span className="mono text-steel text-xs">{t.hasRecords}</span>
              ) : null}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
