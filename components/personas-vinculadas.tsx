"use client";

import Link from "next/link";
import { useState } from "react";
import { alertasPersona } from "@/lib/alertas";
import { filtroPalabras } from "@/lib/filtros";
import { rutaPersona } from "@/lib/rutas";
import type { PersonaDeReferente, ReferenteFicha } from "@/lib/tipos";
import { Texto } from "./campos";
import Pendiente from "./pendiente";
import { Pildora, Vacio } from "./ui";

export default function PersonasVinculadas({ personas, referente: r, personaSel }: {
  personas: PersonaDeReferente[];
  referente: Pick<ReferenteFicha, "id" | "tipo">;
  personaSel: string | null;
}) {
  const [texto, setTexto] = useState("");
  const coincide = filtroPalabras(texto);
  const visibles = personas.filter((p) => coincide(p.nombre, p.barrio, p.puesto_votacion));
  return (
    <>
      <div className="mx-[18px] my-2">
        <Texto type="search" value={texto} onChange={(e) => setTexto(e.target.value)}
          placeholder="Nombre, barrio o puesto" aria-label="Filtrar personas vinculadas por nombre, barrio o puesto" />
        {texto && <p role="status" className="mt-1 text-[13px] text-muted">{visibles.length} de {personas.length} personas</p>}
      </div>
      {visibles.length === 0 ? <Vacio>Sin coincidencias. Pruebe con otro nombre, barrio o puesto.</Vacio> : (
        <ul className="arbol">
          {visibles.map((p) => {
            const sel = p.id === personaSel;
            return (
              <li key={p.id}>
                <Link
                  href={rutaPersona(p.id, r)}
                  prefetch={false}
                  aria-current={sel ? "true" : undefined}
                  className={`relative grid grid-cols-[minmax(0,1fr)_auto] gap-x-2.5 gap-y-0.5 max-[550px]:grid-cols-1 rounded-ctl px-3 py-[9px] transition duration-150 ${
                    sel ? "bg-white shadow-neu-out-sm" : "hover:bg-white/65"
                  }`}
                >
                  <span className="truncate font-semibold" title={p.nombre}>{p.nombre}</span>
                  <span className="row-span-2 flex max-w-[190px] max-[550px]:row-start-3 max-[550px]:max-w-full max-[550px]:justify-start flex-wrap items-center justify-end gap-1 pr-2">
                    {alertasPersona(p)
                      .slice(0, 2)
                      .map((a) => (
                        <Pildora key={a.texto} tono={a.tono}>
                          {a.texto}
                        </Pildora>
                      ))}
                  </span>
                  <span className="truncate text-[13px] text-muted">
                    {p.barrio ?? "Sin barrio"}
                    {p.puesto_votacion ? `, ${p.puesto_votacion}` : ""}
                  </span>
                  <Pendiente />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
