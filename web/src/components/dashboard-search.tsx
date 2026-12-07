"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { EmptyState } from "@/components/empty-state";
import { Search, X } from "@/components/icons";
import { foldForSearch } from "@/lib/text/fold";

/**
 * Client-side live-filter for active and archived project items on Home.
 * Matches against each item's `data-name` attribute, collapses empty list
 * containers to prevent blank slivers, and portals an EmptyState with a Clear
 * button into `#dash-search-empty` when nothing matches.
 */
export function DashboardSearch({
  placeholder,
  label,
  noResults,
  clearSearch,
}: {
  placeholder: string;
  label: string;
  noResults: string;
  clearSearch: string;
}) {
  const [query, setQuery] = useState("");
  const [noMatches, setNoMatches] = useState(false);
  const [emptySlot, setEmptySlot] = useState<HTMLElement | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setEmptySlot(document.getElementById("dash-search-empty"));
  }, []);

  const applyFilter = useCallback((raw: string) => {
    const folded = foldForSearch(raw.trim());
    const activeList = document.getElementById("dash-active-list");
    const archivedList = document.getElementById("dash-archived-list");
    const archivedSection = document.getElementById("dash-archived-section");

    let activeMatches = 0;
    let archivedMatches = 0;
    let totalItems = 0;

    if (activeList) {
      const items = activeList.querySelectorAll<HTMLElement>("[data-name]");
      totalItems += items.length;
      items.forEach((item) => {
        const name = item.getAttribute("data-name") ?? "";
        const match = folded === "" || name.includes(folded);
        item.hidden = !match;
        if (match) activeMatches += 1;
      });
      activeList.hidden = folded !== "" && activeMatches === 0;
    }

    if (archivedList) {
      const items = archivedList.querySelectorAll<HTMLElement>("[data-name]");
      totalItems += items.length;
      items.forEach((item) => {
        const name = item.getAttribute("data-name") ?? "";
        const match = folded === "" || name.includes(folded);
        item.hidden = !match;
        if (match) archivedMatches += 1;
      });
    }

    if (archivedSection) {
      archivedSection.hidden = folded !== "" && archivedMatches === 0;
    }

    setNoMatches(folded !== "" && totalItems > 0 && activeMatches + archivedMatches === 0);
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const next = e.target.value;
      setQuery(next);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => applyFilter(next), 100);
    },
    [applyFilter],
  );

  const clear = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setQuery("");
    applyFilter("");
    inputRef.current?.focus();
  }, [applyFilter]);

  return (
    <>
      <div className="dash-toolbar-search">
        <label className="form-label" htmlFor="dash-search">
          {label}
        </label>
        <div className="search-wrap">
          <span className="icon" aria-hidden="true">
            <Search size={15} />
          </span>
          <input
            ref={inputRef}
            id="dash-search"
            type="search"
            className="search-input"
            value={query}
            placeholder={placeholder}
            onChange={handleChange}
            autoComplete="off"
          />
          {query.length > 0 && (
            <button
              type="button"
              className="search-clear"
              aria-label={clearSearch}
              onClick={clear}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {noMatches &&
        emptySlot &&
        createPortal(
          <div className="mb-4">
            <EmptyState
              icon={<Search size={18} />}
              title={noResults}
              hint={placeholder}
              action={
                <button type="button" className="btn btn-ghost" onClick={clear}>
                  {clearSearch}
                </button>
              }
            />
          </div>,
          emptySlot,
        )}
    </>
  );
}
