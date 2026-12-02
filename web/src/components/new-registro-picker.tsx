"use client";
import Link from "next/link";
import { CreateSheet } from "@/components/create-sheet";
import { Plus } from "@/components/icons";

export type RegistroTargetGroup = { id: string; name: string; partidas: { id: string; name: string }[] };

/**
 * "Nuevo registro" from the project header. A registro belongs to a partida, so
 * the sheet asks which one and opens that partida's composer.
 */
export function NewRegistroPicker({ groups, t }: {
  groups: RegistroTargetGroup[];
  t: { newRegistro: string; pick: string; close: string };
}) {
  return (
    <CreateSheet label={t.newRegistro} closeLabel={t.close} triggerIcon={<Plus size={12} />}>
      {() => (
        <div className="partida-pick">
          <p className="text-steel">{t.pick}</p>
          {groups.map((group) => (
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
          ))}
        </div>
      )}
    </CreateSheet>
  );
}
