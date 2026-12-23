"use client";

import { useState } from "react";
import { BarraAvance, Filtros, Pildora } from "@/components/ui";
import { LISTA, repartirCurules, type VotosLista } from "@/lib/electoral";
import { fmt } from "@/lib/formato";

// Listas al Concejo de cada año. Las curules se calculan con la cifra repartidora.
export default function ListasConcejo({ listas }: { listas: VotosLista[] }) {
  const [anio, setAnio] = useState<"2023" | "2019">("2023");
  const [todas, setTodas] = useState(false);
  const r = repartirCurules(listas.filter((l) => l.anio === Number(anio)));
  const visibles = todas ? r.filas : r.filas.slice(0, 8);
  const max = r.filas[0]?.votos ?? 1;
  return (
    <>
      <Filtros etiqueta="Año de la elección" opciones={[["2023", "2023"], ["2019", "2019"]]} valor={anio} alCambiar={setAnio} className="mb-3 max-w-[220px]" />
      <ul>
        {visibles.map((l) => (
          <li key={l.lista} className="grid grid-cols-[minmax(0,1fr)_70px_52px_76px] items-center gap-3 border-t border-linea py-2 text-[13px] first:border-0 max-[520px]:grid-cols-[minmax(0,1fr)_52px_76px]">
            <span className={`leading-[18px] ${l.lista === LISTA ? "font-bold text-brand" : ""}`}>{l.lista}</span>
            <span className="max-[520px]:hidden"><BarraAvance pct={(100 * l.votos) / max} fina /></span>
            <span className="num text-right font-semibold">{fmt(l.votos)}</span>
            <span className="text-right">{l.curules > 0 && <Pildora>{l.curules} {l.curules === 1 ? "curul" : "curules"}</Pildora>}</span>
          </li>
        ))}
      </ul>
      {r.filas.length > 8 && (
        <button type="button" onClick={() => setTodas((v) => !v)} className="mt-2 min-h-9 cursor-pointer text-[13px] font-semibold text-brand hover:underline">
          {todas ? "Ver menos" : `Ver las ${r.filas.length} listas`}
        </button>
      )}
      <p className="mt-2 text-[12.5px] text-muted">
        Para entrar al reparto se necesitaban cerca de {fmt(Math.ceil(r.umbral))} votos. Aquí van las 18 curules que se reparten por votos;
        la número 19 es para el segundo en la Alcaldía.
      </p>
    </>
  );
}
