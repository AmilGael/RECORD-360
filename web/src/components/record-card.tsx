import type { Registro, Attachment, Location } from "@prisma/client";
import { formatRecordTime, formatTimestamp } from "@/lib/format/datetime";
import type { Lang } from "@/i18n/dictionaries";
import Link from "next/link";
import { Pin, Check, AlertCircle } from "@/components/icons";
import { formatCoords } from "@/lib/format/coords";

type RecordT = { synced: string; sealed: string; sealedNoLocation: string; immutable: string; correct?: string; reply?: string; by?: string; document?: string; capturado?: string; sellado?: string; categoryFallback: string; replyFallback: string; categories: Record<string, string> };
type RegistroWithRelations = Registro & {
  attachments: Attachment[];
  location: Location | null;
  replyTo?: Pick<Registro, "id" | "text" | "hash"> | null;
  clientCapturedAt?: Date | string | null;
};

function Media({ a, t }: { a: Attachment; t: RecordT }) {
  const s = { width: "100%", borderRadius: "var(--radius-sm)", display: "block" } as const;
  if (a.fileType === "IMAGE") {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={a.url} alt="" style={s} />;
  }
  if (a.fileType === "VIDEO") return <video src={a.url} controls style={s} />;
  if (a.fileType === "AUDIO") return <audio src={a.url} controls style={{ width: "100%" }} />;
  return (
    <a href={a.url} target="_blank" rel="noopener noreferrer" className="mono" style={{ display: "inline-flex", alignItems: "center", fontSize: 12, color: "var(--accent-text, var(--accent-deep))", textDecoration: "none", border: "1px solid var(--line-strong)", borderRadius: "var(--radius-sm)", padding: "6px 10px" }}>
      {t.document ?? "Document"}
    </a>
  );
}

export function RecordCard({
  r, t, lang, authorName, correctionHref, replyHref,
}: {
  r: RegistroWithRelations;
  t: RecordT;
  lang: Lang;
  authorName?: string | null;
  correctionHref?: string;
  replyHref?: string;
}) {
  const capturedRaw = r.clientCapturedAt ? new Date(r.clientCapturedAt) : null;
  const sealedDate = r.serverCreatedAt;
  const showDual =
    capturedRaw !== null &&
    Math.abs(sealedDate.getTime() - capturedRaw.getTime()) > 60_000;

  // Recent cards keep the relative line ("hace 5 min") above the zoned time;
  // past a day formatTimestamp would only repeat the absolute time.
  const ageMs = Date.now() - sealedDate.getTime();
  const recent = ageMs >= 0 && ageMs < 24 * 60 * 60_000;
  const ts = formatTimestamp(sealedDate, lang);
  const sealedAt = formatRecordTime(sealedDate, lang);
  const coords =
    r.gpsLat !== null && r.gpsLng !== null
      ? formatCoords(Number(r.gpsLat), Number(r.gpsLng), lang)
      : null;
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", background: "var(--ink)", color: "var(--paper)" }}>
        <span className="mono" style={{ fontSize: 12, letterSpacing: "0.08em", textTransform: "uppercase" }}>{r.category ? t.categories[r.category] ?? r.category : t.categoryFallback}</span>
        {showDual && capturedRaw ? (
          <span className="mono" style={{ fontSize: 12, opacity: 0.7, textAlign: "right" }}>
            <span style={{ display: "block" }}>{t.capturado ?? "Capturado"}: {formatRecordTime(capturedRaw, lang)}</span>
            <span style={{ display: "block" }}>{t.sellado ?? "Sellado"}: {sealedAt}</span>
          </span>
        ) : (
          <span className="mono" style={{ fontSize: 12, opacity: 0.7, textAlign: "right" }}>
            {recent && <span style={{ display: "block" }}>{ts}</span>}
            <span style={{ display: "block" }}>{sealedAt}</span>
          </span>
        )}
      </div>
      <div style={{ padding: 14 }}>
        {authorName && (
          <div className="mono text-steel" style={{ fontSize: 12, marginBottom: 8 }}>{t.by ?? "by"} {authorName}</div>
        )}
        {r.location && (
          <div className="mono text-steel" style={{ fontSize: 12, marginBottom: 8 }}><Pin size={12} style={{ verticalAlign: -2, marginRight: 4 }} />{r.location.label}</div>
        )}
        {r.replyTo && (
          <div className="reply-quote">
            <span className="mono">HASH {r.replyTo.hash.slice(0, 8)}…</span>
            <span>{r.replyTo.text ?? t.replyFallback}</span>
          </div>
        )}
        {r.text && <p style={{ marginBottom: 8 }}>{r.text}</p>}
        {r.attachments.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))", gap: 8, marginTop: 4 }}>
            {r.attachments.map((a) => <Media key={a.id} a={a} t={t} />)}
          </div>
        )}
        <div className="record-status-chips">
          {r.idempotencyKey && <div className="location-chip is-synced"><Check size={12} />{t.synced}</div>}
          <div className={`location-chip${coords ? "" : " is-missing"}`}>
            {coords ? <Pin size={12} /> : <AlertCircle size={12} />}
            {coords ? `${t.sealed} · ${coords}` : t.sealedNoLocation}
          </div>
        </div>
        <div className="mono text-steel" style={{ fontSize: 12, marginTop: 8 }}>
          HASH {r.hash.slice(0, 8)}…{r.hash.slice(-4)} · <Check size={11} style={{ display: "inline", verticalAlign: -1, marginRight: 2 }} />{t.immutable}
        </div>
        {correctionHref && (
          <Link href={correctionHref} className="mono" style={{ display: "inline-flex", marginTop: 8, fontSize: 12, color: "var(--accent-text, var(--accent-deep))", textDecoration: "none" }}>
            {t.correct ?? "Correct"}
          </Link>
        )}
        {replyHref && (
          <Link href={replyHref} className="mono" style={{ display: "inline-flex", marginTop: 8, marginLeft: correctionHref ? 12 : 0, fontSize: 12, color: "var(--accent-text, var(--accent-deep))", textDecoration: "none" }}>
            {t.reply ?? "Reply"}
          </Link>
        )}
      </div>
    </div>
  );
}
