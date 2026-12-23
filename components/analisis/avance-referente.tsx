"use client";

import { useState } from "react";
import { Seleccion } from "@/components/campos";
import { Vacio } from "@/components/ui";
import { FUERA_DE_COMUNA, avanceDePuesto, puestosDeReferente, type Metas, type PersonasDeReferente, type PuestoAnalisis, type ReferenteAnalisis } from "@/lib/electoral";
import { fmt } from "@/lib/formato";

// Al elegir un líder: en qué puestos vota su gente y cuánto le falta a cada puesto para su meta.
export default function AvanceReferente({ puestos, metas, porReferente, referentes }: {
  puestos: PuestoAnalisis[];
  metas: Metas;
  porReferente: PersonasDeReferente[];
  referentes: ReferenteAnalisis[];
}) {
  const [id, setId] = useState("");
  const { total, lista, sinPuesto } = puestosDeReferente(id, porReferente, puestos);
  return (
    <>
      <Seleccion aria-label="Elegir líder" value={id} onChange={(e) => setId(e.target.value)} className="max-w-[420px]">
        <option value="">Elija un líder…</option>
        {referentes.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
      </Seleccion>
      {id && (total === 0 ? <Vacio>Aún no tiene personas vinculadas.</Vacio> : (
        <>
          <p className="num mt-3 text-[13px]">
            <b>{fmt(total)} {total === 1 ? "persona" : "personas"}</b> en {fmt(lista.length)} {lista.length === 1 ? "puesto" : "puestos"}.
            {sinPuesto > 0 && ` ${fmt(sinPuesto)} sin puesto registrado o por asignar.`}
          </p>
          {lista.length > 0 && (
            <div className="mt-2 overflow-x-auto">
              <table className="num w-full text-[13px]">
                <thead>
                  <tr className="text-left text-[12px] text-muted">
                    <th className="py-2 pr-2 font-semibold">Puesto</th>
                    <th className="px-2 py-2 text-right font-semibold">Su gente</th>
                    <th className="px-2 py-2 text-right font-semibold">Total del puesto</th>
                    <th className="py-2 pl-2 text-right font-semibold">Falta para la meta</th>
                  </tr>
                </thead>
                <tbody>
                  {lista.map(({ puesto: p, personas }) => {
                    const a = avanceDePuesto(p, metas);
                    return (
                      <tr key={p.codigo} className="border-t border-linea">
                        <th scope="row" className="py-2.5 pr-2 text-left font-semibold">
                          {p.nombre}<span className="block text-[12px] font-normal text-muted">{p.comuna ?? FUERA_DE_COMUNA}</span>
                        </th>
                        <td className="px-2 py-2.5 text-right font-bold">{fmt(personas)}</td>
                        <td className="px-2 py-2.5 text-right">{fmt(p.personas)}</td>
                        <td className="py-2.5 pl-2 text-right">{!a ? <span className="text-muted">Sin meta</span> : a.faltan === 0 ? "Cumplida" : fmt(a.faltan)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      ))}
    </>
  );
}
