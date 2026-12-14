"use client";
import { useEffect, useId, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Search, X } from "@/components/icons";
import { ProjectSearchResultsPanel, type SearchResultsView } from "@/components/project-search-results";
import { normalizeProjectSearchQuery, PROJECT_SEARCH_MAX_QUERY } from "@/lib/project/search-query";
import { replaceUrlPreservingState } from "@/lib/ui/replace-url";

type T = {
  searchObra: string;
  filter: string;
  searchLoading: string;
  searchError: string;
  searchResults: string;
  searchNoResults: string;
  searchInPartidas: string;
  searchInRegistros: string;
  searchInDocumentos: string;
  searchInCambios: string;
  clearSearch?: string;
};

/**
 * The obra search box. The form stays a GET so it works without JavaScript.
 * With JavaScript, typing searches in place after a short pause.
 */
export function ObraSearch({
  projectId,
  initialQuery,
  initialResults,
  t,
}: {
  projectId: string;
  initialQuery: string;
  initialResults: SearchResultsView | null;
  t: T;
}) {
  const inputId = useId();
  const [q, setQ] = useState(initialQuery);
  const [results, setResults] = useState<SearchResultsView | null>(initialResults);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const ac = new AbortController();
    const timer = window.setTimeout(() => {
      const next = normalizeProjectSearchQuery(q);
      const initial = normalizeProjectSearchQuery(initialQuery);
      const url = new URL(window.location.href);
      const current = url.searchParams.get("q") ?? "";
      if (next !== current) {
        if (next) url.searchParams.set("q", next);
        else url.searchParams.delete("q");
        replaceUrlPreservingState(url);
      }
      if (next.length < 2) {
        setLoading(false);
        setFailed(false);
        setResults(next === initial ? initialResults : null);
        return;
      }
      if (next === initial && initialResults) {
        setResults(initialResults);
        setLoading(false);
        setFailed(false);
        return;
      }
      setLoading(true);
      setFailed(false);
      fetch(`/api/projects/${projectId}/search?q=${encodeURIComponent(next)}`, { signal: ac.signal, cache: "no-store" })
        .then(async (res) => {
          if (!res.ok) throw new Error("search");
          setResults(await res.json() as SearchResultsView);
        })
        .catch((e: unknown) => {
          if (e instanceof DOMException && e.name === "AbortError") return;
          setResults(null);
          setFailed(true);
        })
        .finally(() => {
          if (!ac.signal.aborted) setLoading(false);
        });
    }, 250);
    return () => {
      window.clearTimeout(timer);
      ac.abort();
    };
  }, [q, projectId, initialQuery, initialResults]);

  const panelT = {
    searchResults: t.searchResults,
    searchNoResults: t.searchNoResults,
    searchInPartidas: t.searchInPartidas,
    searchInRegistros: t.searchInRegistros,
    searchInDocumentos: t.searchInDocumentos,
    searchInCambios: t.searchInCambios,
  };

  return (
    <section className="mt-5">
      <form action={`/app/projects/${projectId}`} className="flex flex-wrap items-end gap-2">
        <div className="form-group flex-1 min-w-[220px] m-0">
          <label className="form-label" htmlFor={inputId}>{t.searchObra}</label>
          <div className="search-wrap m-0">
            <Search size={14} className="icon" />
            <input
              id={inputId}
              name="q"
              value={q}
              maxLength={PROJECT_SEARCH_MAX_QUERY}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t.searchObra}
              className="search-input"
            />
            {q && (
              <button
                type="button"
                className="search-clear"
                aria-label={t.clearSearch ?? t.searchObra}
                onClick={() => setQ("")}
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>
        <SubmitButton className="btn btn-ghost">{t.filter}</SubmitButton>
      </form>
      {loading && <p role="status" className="mono text-steel text-xs mt-2 mb-0">{t.searchLoading}</p>}
      {failed && <p role="alert" className="form-error mt-2 mb-0">{t.searchError}</p>}
      {!failed && results && <ProjectSearchResultsPanel projectId={projectId} results={results} t={panelT} />}
    </section>
  );
}
