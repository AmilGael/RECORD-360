"use client";
import Link from "next/link";

export type SearchResultsView = {
  partidas: { id: string; name: string }[];
  registros: { id: string; partidaId: string; partidaName: string; text: string | null }[];
  documentos: { id: string; title: string | null; fileName: string | null; url: string; kind: string }[];
  cambios: { id: string; code: string; title: string }[];
};

export function documentSearchLabel(d: {
  title: string | null;
  fileName?: string | null;
  url: string;
  kind: string;
}): string {
  const title = d.title?.trim();
  if (title) return title;
  const fileName = d.fileName?.trim();
  if (fileName) return fileName;
  const tail = d.url.split("/").pop()?.trim();
  return tail || d.kind;
}

type T = { searchResults: string; searchNoResults: string; searchInPartidas: string; searchInRegistros: string; searchInDocumentos: string; searchInCambios: string };

export function ProjectSearchResultsPanel({ projectId, results, t }: { projectId: string; results: SearchResultsView; t: T }) {
  const empty = !results.partidas.length && !results.registros.length && !results.documentos.length && !results.cambios.length;
  return (
    <div className="card p-4 mt-3">
      <div className="kicker mb-2.5">{t.searchResults}</div>
      {empty && <p className="mono text-steel text-xs m-0">{t.searchNoResults}</p>}
      {results.partidas.length > 0 && (
        <Group label={t.searchInPartidas}>
          {results.partidas.map((p) => (
            <Link key={p.id} href={`/app/partidas/${p.id}`} className="search-hit">{p.name}</Link>
          ))}
        </Group>
      )}
      {results.registros.length > 0 && (
        <Group label={t.searchInRegistros}>
          {results.registros.map((r) => (
            <Link key={r.id} href={`/app/partidas/${r.partidaId}`} className="search-hit">
              <span className="mono text-steel">[{r.partidaName}]</span> {(r.text ?? "").slice(0, 110)}
            </Link>
          ))}
        </Group>
      )}
      {results.documentos.length > 0 && (
        <Group label={t.searchInDocumentos}>
          {results.documentos.map((d) => (
            <a key={d.id} href={d.url} target="_blank" rel="noopener noreferrer" className="search-hit">{documentSearchLabel(d)}</a>
          ))}
        </Group>
      )}
      {results.cambios.length > 0 && (
        <Group label={t.searchInCambios}>
          {results.cambios.map((c) => (
            <Link key={c.id} href={`/app/projects/${projectId}/cambios/${c.id}`} className="search-hit">{c.code} · {c.title}</Link>
          ))}
        </Group>
      )}
    </div>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mb-3 last:mb-0">
      <div className="form-label mb-1">{label}</div>
      <div className="grid gap-1">{children}</div>
    </div>
  );
}
