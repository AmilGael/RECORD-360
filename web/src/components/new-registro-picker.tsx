"use client";
import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { CreateSheet } from "@/components/create-sheet";
import { Plus, Search, X } from "@/components/icons";

export type RegistroTargetGroup = { id: string; name: string; partidas: { id: string; name: string }[] };

function fold(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function PickerBody({
  groups,
  t,
}: {
  groups: RegistroTargetGroup[];
  t: { pick: string; searchPlaceholder?: string; noResults?: string; clearSearch?: string };
}) {
  const [query, setQuery] = useState("");
  const searchId = useId();

  const filtered = useMemo(() => {
    const q = fold(query.trim());
    if (!q) return groups;
    return groups
      .map((group) => {
        const blockMatch = fold(group.name).includes(q);
        return {
          ...group,
          partidas: blockMatch
            ? group.partidas
            : group.partidas.filter((p) => fold(p.name).includes(q)),
        };
      })
      .filter((group) => group.partidas.length > 0);
  }, [groups, query]);

  return (
    <div className="partida-pick">
      <p className="text-steel mt-0 mb-3 text-sm">{t.pick}</p>
      <div className="search-wrap mb-4">
        <Search size={14} className="icon" />
        <input
          id={searchId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.searchPlaceholder ?? t.pick}
          aria-label={t.searchPlaceholder ?? t.pick}
          className="search-input"
        />
        {query && (
          <button
            type="button"
            className="search-clear"
            aria-label={t.clearSearch ?? "Clear"}
            onClick={() => setQuery("")}
          >
            <X size={14} />
          </button>
        )}
      </div>
      {filtered.length === 0 ? (
        <p className="text-steel text-sm py-4 m-0">{t.noResults ?? "..."}</p>
      ) : (
        filtered.map((group) => (
          <section key={group.id}>
            <h3 className="kicker">{group.name}</h3>
            <ul>
              {group.partidas.map((partida) => (
                <li key={partida.id}>
                  <Link href={`/app/partidas/${partida.id}#composer`} className="partida-pick-link">
                    {partida.name}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}

/**
 * "Nuevo registro" from the project header. A registro belongs to a partida, so
 * the sheet asks which one and opens that partida's composer.
 */
export function NewRegistroPicker({ groups, t }: {
  groups: RegistroTargetGroup[];
  t: {
    newRegistro: string;
    pick: string;
    close: string;
    searchPlaceholder?: string;
    noResults?: string;
    clearSearch?: string;
  };
}) {
  return (
    <CreateSheet label={t.newRegistro} closeLabel={t.close} triggerIcon={<Plus size={14} />}>
      {() => <PickerBody groups={groups} t={t} />}
    </CreateSheet>
  );
}
