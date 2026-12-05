import type { Partida } from "@prisma/client";
import { formatTimestamp } from "@/lib/format/datetime";
import type { Lang } from "@/i18n/dictionaries";
import { restorePartidaForm, purgePartidaForm } from "@/app/actions/partida-crud";
import { SubmitButton } from "@/components/submit-button";
import { InlineActionForm } from "@/components/inline-action-form";

type RecycleT = { recycleTitle: string; restore: string; deleteForever: string; deletedBy: string; hasRecords: string; unknownName: string };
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
  return (
    <div style={{ marginTop: 20 }}>
      <div className="kicker" style={{ marginBottom: 8 }}>{t.recycleTitle}</div>
      <div className="repo-list">
        {rows.map((p) => (
          <div key={p.id} className="cr-row" style={{ justifyContent: "space-between" }}>
            <span className="cr-main">
              <span className="cr-title" style={{ color: "var(--steel)" }}>{p.name}</span>
              <span className="cr-meta">{t.deletedBy} {p.deletedById ? (deleterMap.get(p.deletedById) ?? t.unknownName) : t.unknownName} · {p.deletedAt ? formatTimestamp(p.deletedAt, lang) : ""}</span>
            </span>
            <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
              <InlineActionForm action={restorePartidaForm} className="inline-confirm">
                <input type="hidden" name="partidaId" value={p.id} />
                <SubmitButton className="btn btn-ghost" style={{ padding: "0.3rem 0.7rem", fontSize: "0.75rem" }}>{t.restore}</SubmitButton>
              </InlineActionForm>
              {canPurge && p._count.registros === 0 ? (
                <InlineActionForm action={purgePartidaForm} className="inline-confirm">
                  <input type="hidden" name="partidaId" value={p.id} />
                  <SubmitButton className="btn btn-accent" style={{ padding: "0.3rem 0.7rem", fontSize: "0.75rem" }}>{t.deleteForever}</SubmitButton>
                </InlineActionForm>
              ) : p._count.registros > 0 ? (
                <span className="mono text-steel" style={{ fontSize: "0.75rem" }}>{t.hasRecords}</span>
              ) : null}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
