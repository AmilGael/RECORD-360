"use client";
import type { FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Lang } from "@/i18n/dictionaries";
import { LocaleDateInput } from "@/components/locale-date-input";
import { SubmitButton } from "@/components/submit-button";
import { Disclosure } from "@/components/ui/disclosure";
import { Filter, Search, X } from "@/components/icons";
import { partidaFilterSubmit } from "@/lib/project/partida-filter";
import { projectTabHref } from "@/lib/project/tabs";
import { replaceUrlPreservingState } from "@/lib/ui/replace-url";

export type PartidaFilterBarT = {
  searchPartidas: string; filter: string; clear: string; optional: string;
  facetTags: string; facetProgress: string; facetProgressMin: string; facetProgressMax: string;
  facetOpenCambios: string; facetCreated: string; facetCreatedFrom: string; facetCreatedTo: string;
  clearSearch?: string;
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
  const router = useRouter();
  const activeFacetCount =
    facets.selected.tags.length +
    (facets.selected.progressMin != null ? 1 : 0) +
    (facets.selected.progressMax != null ? 1 : 0) +
    (facets.selected.openCambios ? 1 : 0) +
    (facets.selected.createdFrom ? 1 : 0) +
    (facets.selected.createdTo ? 1 : 0);

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const { q: nextQ, params, facetsChanged } = partidaFilterSubmit(
      new FormData(e.currentTarget),
      facets.selected,
    );
    if (!facetsChanged) {
      const url = new URL(window.location.href);
      const current = url.searchParams.get("q") ?? "";
      if (nextQ !== current) {
        if (nextQ) url.searchParams.set("q", nextQ);
        else url.searchParams.delete("q");
        replaceUrlPreservingState(url);
      }
      return;
    }
    router.push(projectTabHref(projectId, "partidas", params));
  }

  return (
    <form action={projectTabHref(projectId, "partidas")} onSubmit={handleSubmit} className="tree-filter partida-filter-bar grid gap-3">
      <div className="form-group m-0">
        <label className="form-label" htmlFor={`partida-q-${projectId}`}>{t.searchPartidas}</label>
        <div className="search-wrap m-0">
          <Search size={14} className="icon" />
          <input
            id={`partida-q-${projectId}`}
            name="q"
            value={q}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder={t.searchPartidas}
            className="search-input"
          />
          {q && (
            <button
              type="button"
              className="search-clear"
              aria-label={t.clearSearch ?? t.clear}
              onClick={() => onQueryChange("")}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>
      {/* WS4F: the active block is fixed by the workspace context (Bloques
          overview / space nav switch it), not by a second selector nested
          inside this filter form — a hidden field just preserves it across
          facet-only submissions. */}
      <input type="hidden" name="block" value={block} />
      <Disclosure
        title={
          <>
            <Filter size={14} />
            <span>{t.filter}</span>
          </>
        }
        count={activeFacetCount > 0 ? activeFacetCount : undefined}
        defaultOpen={facets.hasActive}
      >
        <div className="grid gap-3.5 px-3.5 pb-3.5 pt-1">
          {facets.tagCounts.length > 0 && (
            <div className="grid gap-1.5">
              <div className="form-label">{t.facetTags}</div>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                {facets.tagCounts.map(([name, count]) => (
                  <label key={name} className="inline-flex items-center gap-1.5 text-sm cursor-pointer">
                    <input type="checkbox" name="tags" value={name} defaultChecked={facets.selected.tags.includes(name)} />
                    <span>{name}</span>
                    <span className="mono tabular text-steel text-xs">({count})</span>
                  </label>
                ))}
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-end gap-3">
            <span className="form-label mb-2">{t.facetProgress}</span>
            <label className="form-group m-0">
              <span className="form-label">{t.facetProgressMin} {t.optional}</span>
              <input name="pmin" type="number" min={0} max={100} defaultValue={facets.selected.progressMin ?? ""} placeholder={t.facetProgressMin} className="input w-24" />
            </label>
            <label className="form-group m-0">
              <span className="form-label">{t.facetProgressMax} {t.optional}</span>
              <input name="pmax" type="number" min={0} max={100} defaultValue={facets.selected.progressMax ?? ""} placeholder={t.facetProgressMax} className="input w-24" />
            </label>
          </div>
          <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" name="cambios" value="open" defaultChecked={facets.selected.openCambios} />
            <span>{t.facetOpenCambios}</span>
          </label>
          <div role="group" aria-label={t.facetCreated} className="flex flex-wrap items-end gap-3">
            <span className="form-label mb-2">{t.facetCreated}</span>
            <div className="form-group m-0">
              <label className="form-label" htmlFor={`partida-ffrom-${projectId}`}>{t.facetCreatedFrom} {t.optional}</label>
              <LocaleDateInput
                key={`from-${facets.selected.createdFrom}`}
                id={`partida-ffrom-${projectId}`}
                name="ffrom"
                lang={lang}
                className="input w-44"
                defaultValue={facets.selected.createdFrom}
              />
            </div>
            <div className="form-group m-0">
              <label className="form-label" htmlFor={`partida-fto-${projectId}`}>{t.facetCreatedTo} {t.optional}</label>
              <LocaleDateInput
                key={`to-${facets.selected.createdTo}`}
                id={`partida-fto-${projectId}`}
                name="fto"
                lang={lang}
                className="input w-44"
                defaultValue={facets.selected.createdTo}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <SubmitButton className="btn btn-ink btn-sm">{t.filter}</SubmitButton>
            {/* One Limpiar at a time: here while a facet is applied, below the
                disclosure when only the name search is. */}
            {facets.hasActive && (
              <Link
                href={projectTabHref(projectId, "partidas", { block })}
                onClick={onClear}
                className="btn btn-ghost btn-sm"
              >
                {t.clear}
              </Link>
            )}
          </div>
        </div>
      </Disclosure>
      {hasFilters && !facets.hasActive && (
        <div className="flex items-center gap-2">
          <Link
            href={projectTabHref(projectId, "partidas", { block })}
            onClick={onClear}
            className="btn btn-ghost btn-sm"
          >
            {t.clear}
          </Link>
        </div>
      )}
    </form>
  );
}
