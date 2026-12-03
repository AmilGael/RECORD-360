"use client";
import Link from "next/link";
import type { Lang } from "@/i18n/dictionaries";
import { LocaleDateInput } from "@/components/locale-date-input";
import { SubmitButton } from "@/components/submit-button";
import { Search } from "@/components/icons";
import { projectTabHref } from "@/lib/project/tabs";

export type PartidaFilterBarT = {
  searchPartidas: string; filter: string; clear: string; optional: string;
  facetTags: string; facetProgress: string; facetProgressMin: string; facetProgressMax: string;
  facetOpenCambios: string; facetCreated: string; facetCreatedFrom: string; facetCreatedTo: string;
};

export type PartidaFacets = {
  tagCounts: [string, number][];
  selected: { tags: string[]; progressMin: number | null; progressMax: number | null; openCambios: boolean; createdFrom: string; createdTo: string };
  hasActive: boolean;
};

/**
 * Search bar on top of the partida cards, with the facet filters folded under
 * it. The name box is controlled by the caller, which filters the cards as the
 * user types (accent-insensitive) and keeps `q` in the URL; the facets submit
 * as a GET form to the Partidas route.
 */
export function PartidaFilterBar({
  projectId, block, q, onQueryChange, onClear, hasFilters, facets, lang, t,
}: {
  projectId: string;
  /** The workspace's bloque, kept across facet submissions. */
  block: string;
  q: string;
  onQueryChange: (q: string) => void;
  /** Called when "Clear" is followed, so the caller can empty the box too. */
  onClear: () => void;
  hasFilters: boolean;
  facets: PartidaFacets;
  lang: Lang;
  t: PartidaFilterBarT;
}) {
  return (
    <form action={projectTabHref(projectId, "partidas")} className="tree-filter partida-filter-bar">
      <div className="form-group" style={{ marginBottom: 0 }}>
        <label className="form-label" htmlFor={`partida-q-${projectId}`}>{t.searchPartidas}</label>
        <div className="search-wrap" style={{ marginBottom: 0 }}>
          <span className="icon" aria-hidden="true"><Search size={13} /></span>
          <input
            id={`partida-q-${projectId}`}
            name="q"
            value={q}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder={t.searchPartidas}
            className="search-input"
          />
        </div>
      </div>
      {/* WS4F: the active block is fixed by the workspace context (Bloques
          overview / space nav switch it), not by a second selector nested
          inside this filter form — a hidden field just preserves it across
          facet-only submissions. */}
      <input type="hidden" name="block" value={block} />
      <details className="facet-panel" open={facets.hasActive}>
        <summary className="form-label" style={{ cursor: "pointer" }}>{t.filter}</summary>
        <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
          {facets.tagCounts.length > 0 && (
            <div>
              <div className="form-label">{t.facetTags}</div>
              {facets.tagCounts.map(([name, count]) => (
                <label key={name} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: "0.8rem" }}>
                  <input type="checkbox" name="tags" value={name} defaultChecked={facets.selected.tags.includes(name)} />
                  {name} <span className="mono text-steel" style={{ fontSize: "0.75rem" }}>({count})</span>
                </label>
              ))}
            </div>
          )}
          <div style={{ display: "flex", gap: 6, alignItems: "end", flexWrap: "wrap" }}>
            <span className="form-label" style={{ margin: 0 }}>{t.facetProgress}</span>
            <label className="form-group" style={{ margin: 0 }}>
              <span className="form-label">{t.facetProgressMin} {t.optional}</span>
              <input name="pmin" type="number" min={0} max={100} defaultValue={facets.selected.progressMin ?? ""} placeholder={t.facetProgressMin} className="input" style={{ width: 80 }} />
            </label>
            <label className="form-group" style={{ margin: 0 }}>
              <span className="form-label">{t.facetProgressMax} {t.optional}</span>
              <input name="pmax" type="number" min={0} max={100} defaultValue={facets.selected.progressMax ?? ""} placeholder={t.facetProgressMax} className="input" style={{ width: 80 }} />
            </label>
          </div>
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: "0.8rem" }}>
            <input type="checkbox" name="cambios" value="open" defaultChecked={facets.selected.openCambios} />
            {t.facetOpenCambios}
          </label>
          <div role="group" aria-label={t.facetCreated} style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
            <span className="form-label" style={{ margin: 0 }}>{t.facetCreated}</span>
            <div className="form-group" style={{ margin: 0 }}>
              <label className="form-label" htmlFor={`partida-ffrom-${projectId}`}>{t.facetCreatedFrom} {t.optional}</label>
              <LocaleDateInput
                key={`from-${facets.selected.createdFrom}`}
                id={`partida-ffrom-${projectId}`}
                name="ffrom"
                lang={lang}
                className="input"
                style={{ width: 170 }}
                defaultValue={facets.selected.createdFrom}
              />
            </div>
            <div className="form-group" style={{ margin: 0 }}>
              <label className="form-label" htmlFor={`partida-fto-${projectId}`}>{t.facetCreatedTo} {t.optional}</label>
              <LocaleDateInput
                key={`to-${facets.selected.createdTo}`}
                id={`partida-fto-${projectId}`}
                name="fto"
                lang={lang}
                className="input"
                style={{ width: 170 }}
                defaultValue={facets.selected.createdTo}
              />
            </div>
          </div>
        </div>
      </details>
      <div style={{ display: "flex", gap: 8 }}>
        <SubmitButton className="btn btn-ghost" style={{ padding: "0.45rem 0.7rem", fontSize: "0.75rem" }}>{t.filter}</SubmitButton>
        {hasFilters && (
          <Link
            href={projectTabHref(projectId, "partidas", { block })}
            onClick={onClear}
            className="btn btn-ghost"
            style={{ padding: "0.45rem 0.7rem", fontSize: "0.75rem" }}
          >
            {t.clear}
          </Link>
        )}
      </div>
    </form>
  );
}
