"use client";

import { useState } from "react";
import { BarraAvance, Filtros, Vacio } from "@/components/ui";
import { FUERA_DE_COMUNA, avanceDePuesto, resumenMetas, type Metas, type PersonasDeReferente, type PuestoAnalisis, type ReferenteAnalisis } from "@/lib/electoral";
import { sinTildes } from "@/lib/filtros";
import { fmt } from "@/lib/formato";
import DetallePuesto from "./detalle-puesto";

type Orden = "faltan" | "meta" | "votos" | "personas";
type Comparar = (a: PuestoAnalisis, b: PuestoAnalisis) => number;
// Los dudosos van al final: no se sabe cuánta gente tienen.
const porDiferencia: Comparar = (a, b) =>
  Number(!!a.dudoso) - Number(!!b.dudoso) || a.personas - a.candidato - (b.personas - b.candidato);

export default function TablaPuestos({ puestos, metas, porReferente, referentes }: {
  puestos: PuestoAnalisis[];
  metas: Metas;
  porReferente: PersonasDeReferente[];
  referentes: ReferenteAnalisis[];
}) {
  const [orden, setOrden] = useState<Orden>("faltan");
  const [texto, setTexto] = useState("");
  const [todos, setTodos] = useState(false);
  const [abierto, setAbierto] = useState<string | null>(null);

  // Primero donde más gente falta para la meta; los que no tienen meta, después.
  const faltaMeta = (p: PuestoAnalisis) => avanceDePuesto(p, metas)?.faltan ?? -1;
  const comparar: Record<Orden, Comparar> = {
    faltan: porDiferencia,
    meta: (a, b) => faltaMeta(b) - faltaMeta(a) || porDiferencia(a, b),
    votos: (a, b) => b.candidato - a.candidato,
    personas: (a, b) => b.personas - a.personas,
  };
  const t = sinTildes(texto.trim());
  const filas = puestos.filter((p) => !t || sinTildes(`${p.nombre} ${p.comuna ?? FUERA_DE_COMUNA}`).includes(t)).sort(comparar[orden]);
  const visibles = todos || t ? filas : filas.slice(0, 15);
  const r = resumenMetas(puestos, metas);

  return (
    <>
      <p className="num mb-3 rounded-ctl bg-neu px-4 py-3 text-[13px] shadow-neu-in">
        {r.puestos === 0
          ? "Todavía no hay metas. Toque un puesto para ponerle una."
          : <><b>{fmt(r.personas)} de {fmt(r.meta)} personas</b> en {r.puestos === 1 ? "el puesto que tiene meta" : `los ${fmt(r.puestos)} puestos que tienen meta`}. {r.cumplidos === 1 ? "1 ya la cumplió." : `${fmt(r.cumplidos)} ya la cumplieron.`}</>}
      </p>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Filtros etiqueta="Ordenar puestos" className="min-w-[460px] max-[620px]:w-full max-[620px]:min-w-0" valor={orden} alCambiar={setOrden}
          opciones={[["faltan", "Menos que en 2023"], ["meta", "Lejos de la meta"], ["votos", "Más votos 2023"], ["personas", "Más personas hoy"]]} />
        <input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar puesto o comuna" aria-label="Buscar puesto o comuna"
          className="h-10 min-w-[220px] flex-1 rounded-ctl bg-neu px-4 text-[14px] shadow-neu-in" />
      </div>
      {filas.length === 0 ? <Vacio>Ningún puesto coincide con la búsqueda.</Vacio> : (
        <div className="overflow-x-auto">
          <table className="num w-full text-[13px]">
            <thead>
              <tr className="text-left text-[12px] text-muted">
                <th className="py-2 pr-2 font-semibold">Puesto</th>
                <th className="px-2 py-2 text-right font-semibold">Votos 2023</th>
                <th className="px-2 py-2 text-right font-semibold">Personas hoy</th>
                <th className="px-2 py-2 text-right font-semibold max-[700px]:hidden">Diferencia</th>
                <th className="w-[190px] py-2 pl-4 font-semibold max-[700px]:w-[84px] max-[700px]:pl-2">Meta</th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((p) => {
                const d = p.personas - p.candidato;
                const avance = avanceDePuesto(p, metas);
                const meta = metas[p.codigo];
                return (
                  <tr key={p.codigo} className="border-t border-linea">
                    <th scope="row" className="py-1 pr-2 text-left font-semibold">
                      <button type="button" onClick={() => setAbierto(p.codigo)} className="min-h-10 w-full cursor-pointer rounded-[10px] py-1.5 text-left hover:text-brand hover:underline">
                        {p.nombre}
                        <span className="block text-[12px] font-normal text-muted">{p.comuna ?? FUERA_DE_COMUNA}</span>
                      </button>
                    </th>
                    <td className="px-2 py-2.5 text-right">{fmt(p.candidato)}</td>
                    <td className="px-2 py-2.5 text-right">{p.dudoso ? <span className="text-muted">Por asignar</span> : fmt(p.personas)}</td>
                    <td className={`px-2 py-2.5 text-right font-bold max-[700px]:hidden ${p.dudoso ? "text-muted" : d < 0 ? "text-warn-ink" : "text-brand"}`}>{p.dudoso ? "—" : `${d > 0 ? "+" : ""}${fmt(d)}`}</td>
                    <td className="py-2.5 pl-4 max-[700px]:pl-2">
                      {avance ? (
                        <>
                          <span className="flex justify-between gap-2"><b>{fmt(avance.meta)}</b><span className="text-muted">{fmt(avance.pct)} %</span></span>
                          <BarraAvance pct={avance.pct} fina className="mt-1" />
                        </>
                      ) : meta ? <b>{fmt(meta)}</b> : <span className="text-muted">Sin meta</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {!t && filas.length > 15 && (
        <button type="button" onClick={() => setTodos((v) => !v)} className="mt-2 min-h-9 cursor-pointer text-[13px] font-semibold text-brand hover:underline">
          {todos ? "Ver menos" : `Ver los ${filas.length} puestos`}
        </button>
      )}
      <p className="mt-2 text-[12.5px] text-muted">
        Toque un puesto para ponerle meta y ver quién trae gente ahí. Diferencia: personas registradas hoy menos votos de 2023.
      </p>
      <DetallePuesto puesto={puestos.find((p) => p.codigo === abierto) ?? null} meta={abierto ? metas[abierto] : undefined}
        porReferente={porReferente} referentes={referentes} alCerrar={() => setAbierto(null)} />
    </>
  );
}
