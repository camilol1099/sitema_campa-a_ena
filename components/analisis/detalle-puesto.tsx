"use client";

import { useState, useTransition } from "react";
import { guardarMeta } from "@/app/(privado)/analisis/acciones";
import { Campo, Texto } from "@/components/campos";
import { Dialogo } from "@/components/dialogo";
import { useToast } from "@/components/toast";
import { Boton } from "@/components/ui";
import { FUERA_DE_COMUNA, referentesDePuesto, type PersonasDeReferente, type PuestoAnalisis, type ReferenteAnalisis } from "@/lib/electoral";
import { fmt } from "@/lib/formato";

type Props = {
  puesto: PuestoAnalisis | null;
  meta: number | undefined;
  porReferente: PersonasDeReferente[];
  referentes: ReferenteAnalisis[];
  alCerrar: () => void;
};

// Detalle de un puesto: sus cifras, su meta y quién trae gente ahí.
export default function DetallePuesto({ puesto, alCerrar, ...resto }: Props) {
  return (
    <Dialogo abierto={!!puesto} alCerrar={alCerrar} titulo={puesto?.nombre ?? ""} descripcion={puesto ? puesto.comuna ?? FUERA_DE_COMUNA : undefined}>
      {puesto && <Contenido key={puesto.codigo} puesto={puesto} alCerrar={alCerrar} {...resto} />}
    </Dialogo>
  );
}

function Contenido({ puesto: p, meta, porReferente, referentes, alCerrar }: Props & { puesto: PuestoAnalisis }) {
  const [texto, setTexto] = useState(meta ? String(meta) : "");
  const [error, setError] = useState("");
  const [guardando, iniciar] = useTransition();
  const avisar = useToast();
  const quienes = referentesDePuesto(p.codigo, porReferente, referentes);
  const guardar = (valor: string) =>
    iniciar(async () => {
      setError("");
      const r = await guardarMeta(p.codigo, valor).catch(() => ({ ok: false, mensaje: "No se pudo guardar. Revise su conexión e intente de nuevo." }));
      if (!r.ok) return setError(r.mensaje);
      avisar(r.mensaje);
      alCerrar();
    });

  return (
    <>
      <dl className="num grid grid-cols-3 gap-2.5">
        {([["Votos 2023", fmt(p.candidato)], ["Votos de la lista", fmt(p.lista)], ["Personas hoy", p.dudoso ? "Por asignar" : fmt(p.personas)]] as const).map(([k, v]) => (
          <div key={k} className="min-w-0 rounded-ctl bg-neu px-3 py-2.5 shadow-neu-in">
            <dt className="text-[12px] text-muted">{k}</dt>
            <dd className="font-semibold">{v}</dd>
          </div>
        ))}
      </dl>

      <form className="mt-4" onSubmit={(e) => { e.preventDefault(); guardar(texto); }}>
        <Campo etiqueta="Meta de personas registradas en este puesto" error={error} ayuda="Cuántas personas quiere tener registradas aquí.">
          <Texto inputMode="numeric" autoComplete="off" value={texto} invalido={!!error} onChange={(e) => setTexto(e.target.value)} placeholder="Sin meta" />
        </Campo>
        <div className="mt-3 flex flex-wrap justify-end gap-2.5">
          {meta !== undefined && <Boton disabled={guardando} onClick={() => guardar("")}>Quitar meta</Boton>}
          <Boton type="submit" variante="pri" disabled={guardando || !texto.trim()}>{guardando ? "Guardando…" : "Guardar meta"}</Boton>
        </div>
      </form>

      <h3 className="mt-5 mb-1 text-[15px] font-bold">Quién trae gente aquí</h3>
      {p.dudoso ? (
        <p className="text-[13px] text-muted">Hay personas registradas con este nombre de puesto, pero falta saber en cuál de las dos sedes votan.</p>
      ) : quienes.length === 0 ? (
        <p className="text-[13px] text-muted">Nadie tiene personas registradas en este puesto.</p>
      ) : (
        <ul className="num text-[13px]">
          {quienes.map((q) => (
            <li key={q.id} className="flex justify-between gap-3 border-t border-linea py-2 first:border-0">
              <span className="min-w-0 break-words">{q.nombre}</span>
              <b>{fmt(q.personas)}</b>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
