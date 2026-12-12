"use client";

import Link from "next/link";
import { useState } from "react";
import { Texto } from "./campos";
import { EJES, type SlugEje } from "@/lib/ejes";
import { filtrarReferentes } from "@/lib/filtros";
import type { ReferenteResumen } from "@/lib/tipos";
import Pendiente from "./pendiente";
import { Avatar, Vacio } from "./ui";

export default function ListaReferentes({
  eje,
  referentes,
  seleccionado,
}: {
  eje: SlugEje;
  referentes: ReferenteResumen[];
  seleccionado: string | null;
}) {
  const [texto, setTexto] = useState("");
  const [orden, setOrden] = useState("cantidad");
  const conf = EJES[eje];

  const lista = filtrarReferentes(referentes, texto);
  if (orden === "nombre") lista.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

  return (
    <>
      <div className="px-[18px] pt-[18px] pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[16px] leading-[22px] font-bold">{conf.titulo}</h2>
          <span role="status" className="num text-[13px] text-muted">{lista.length} de {referentes.length}</span>
        </div>
        <select value={orden} aria-label="Ordenar referentes" className="mt-1 cursor-pointer rounded-md text-[13px] font-medium text-brand" onChange={(e) => setOrden(e.target.value)}>
          <option value="cantidad">Más personas primero</option>
          <option value="nombre">Nombre de A a Z</option>
        </select>
        <Texto
          type="search"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Filtrar por nombre o cédula"
          aria-label={`Filtrar ${conf.varios} por nombre o cédula`}
          className="mt-3 h-[38px]"
        />
      </div>

      <div className="panel-cuerpo">
        {lista.length === 0 ? (
          <Vacio>No hay {conf.varios} con ese nombre o cédula.</Vacio>
        ) : (
          <ul className="pb-2">
            {lista.map((r) => {
              const sel = r.id === seleccionado;
              const extra = r.tipo === "empresario" ? r.empresa : r.tipo === "aliado" ? r.zona_influencia : null;
              return (
                <li key={r.id} className="mx-2.5 mb-1.5">
                  <Link
                    href={`/${eje}?referente=${r.id}`}
                    prefetch={false}
                    aria-current={sel ? "true" : undefined}
                    className={`relative grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-[16px] px-3.5 py-3 transition duration-150 ${
                      sel
                        ? "bg-white shadow-neu-out-sm before:absolute before:top-3.5 before:bottom-3.5 before:-left-px before:w-1 before:rounded before:bg-grad"
                        : "hover:bg-white/60"
                    }`}
                  >
                    <span className="row-span-2">
                      <Avatar id={r.id} nombre={r.nombre} />
                    </span>
                    <span className="truncate font-semibold" title={r.nombre}>{r.nombre}</span>
                    <span className="num row-span-2 pr-2 text-right text-[15px] font-bold">
                      {r.total_personas}
                      <small className="block text-[12px] font-normal text-muted">
                        {r.total_personas === 1 ? "persona" : "personas"}
                      </small>
                    </span>
                    <span className="truncate text-[13px] text-muted">
                      {r.barrio ?? "Sin barrio"}
                      {extra ? `, ${extra}` : ""}
                    </span>
                    <Pendiente />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
