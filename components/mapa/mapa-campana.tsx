"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import {
  confirmarUbicacionPuesto,
  guardarUbicacionPuesto,
  personasDePuesto,
  type PersonaDePuesto,
} from "@/app/(privado)/mapa/acciones";
import { fmt } from "@/lib/formato";
import { ESCALA, RURAL, agruparPuestos, personasPorComuna, ubicado, type ComunaBD, type PuestoBD, type PuestoMapa } from "@/lib/mapa";
import { useToast } from "../toast";
import { BarraAvance, Filtros, Pildora, Vacio, Vidrio, claseBoton } from "../ui";
import type { Seleccion } from "./lienzo";

// Leaflet usa el navegador (window): se carga solo en el cliente.
const Lienzo = dynamic(() => import("./lienzo"), {
  ssr: false,
  loading: () => <div className="grid h-full place-items-center text-muted">Cargando el mapa…</div>,
});

type Vista = "comunas" | "puestos" | "pendientes";

export default function MapaCampana({ puestos: crudos, comunas }: { puestos: PuestoBD[]; comunas: ComunaBD[] }) {
  const puestos = useMemo(() => agruparPuestos(crudos), [crudos]);
  const { lista: porComuna, sinUbicar } = useMemo(
    () => personasPorComuna(puestos, comunas.map((c) => c.nombre)),
    [puestos, comunas],
  );
  const comunasConCifra = useMemo(
    () => comunas.map((c) => ({ ...c, personas: porComuna.find((x) => x.nombre === c.nombre)?.personas ?? 0 })),
    [comunas, porComuna],
  );
  const pendientes = puestos.filter((p) => !ubicado(p));
  const total = puestos.reduce((s, p) => s + p.personas, 0);

  const [capas, setCapas] = useState({ comunas: true, puestos: true });
  const [vista, setVista] = useState<Vista>("comunas");
  const [seleccion, setSeleccion] = useState<Seleccion>(null);
  const [ubicando, setUbicando] = useState<{ clave: string; punto: [number, number] | null } | null>(null);

  const puestoSel = seleccion?.tipo === "puesto" ? puestos.find((p) => p.clave === seleccion.clave) ?? null : null;
  const comunaSel = seleccion?.tipo === "comuna" ? comunasConCifra.find((c) => c.nombre === seleccion.nombre) ?? null : null;

  const elegir = (s: Seleccion) => {
    setUbicando(null);
    setSeleccion(s);
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_400px] gap-(--gap) max-[1100px]:grid-cols-1">
      <Vidrio className="relative h-[calc(100dvh-190px)] min-h-[520px] overflow-hidden rounded-pane max-[1100px]:h-[62dvh] max-[1100px]:min-h-[380px]">
        <Lienzo
          comunas={comunasConCifra}
          puestos={puestos}
          capas={capas}
          seleccion={seleccion}
          ubicando={ubicando}
          alSeleccionar={elegir}
          alElegirPunto={(punto) => setUbicando((u) => (u ? { ...u, punto } : u))}
        />
        <Leyenda />
        {ubicando && (
          <div className="absolute top-3 right-3 left-14 z-[500] rounded-ctl bg-[rgba(16,32,14,.88)] px-4 py-2.5 text-[14px] text-white shadow-lg">
            {ubicando.punto
              ? "Puede arrastrar el punto para ajustarlo. Cuando esté bien, toque «Guardar ubicación»."
              : "Haga clic en el mapa, en el sitio exacto donde queda el puesto."}
          </div>
        )}
      </Vidrio>

      <Vidrio fuerte className="flex max-h-[calc(100dvh-190px)] min-h-0 flex-col gap-3 overflow-hidden rounded-pane p-4 max-[1100px]:max-h-none">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Capas del mapa">
          {(
            [
              ["comunas", "Comunas"],
              ["puestos", "Puestos de votación"],
            ] as const
          ).map(([k, t]) => (
            <button
              key={k}
              type="button"
              aria-pressed={capas[k]}
              onClick={() => setCapas((c) => ({ ...c, [k]: !c[k] }))}
              className={`cursor-pointer rounded-full px-3 py-1.5 text-[13px] font-semibold transition ${
                capas[k] ? "bg-brand text-white" : "bg-neu text-muted shadow-neu-in"
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          {puestoSel ? (
            <FichaPuesto
              key={puestoSel.clave}
              p={puestoSel}
              ubicando={ubicando?.clave === puestoSel.clave ? ubicando : null}
              alUbicar={(punto) => setUbicando({ clave: puestoSel.clave, punto })}
              alCancelar={() => setUbicando(null)}
              alCerrar={() => elegir(null)}
            />
          ) : comunaSel ? (
            <FichaComuna c={comunaSel} puestos={puestos.filter((p) => ubicado(p) && p.comuna === comunaSel.nombre)} alElegir={elegir} alCerrar={() => elegir(null)} />
          ) : (
            <>
              <Filtros
                etiqueta="Qué ver en la lista"
                valor={vista}
                alCambiar={setVista}
                opciones={[
                  ["comunas", "Comunas"],
                  ["puestos", "Puestos"],
                  ["pendientes", `Por ubicar (${pendientes.length})`],
                ]}
                className="mb-3"
              />
              {vista === "comunas" && (
                <Ranking
                  titulo="Dónde hay más personas (por puesto de votación)"
                  filas={porComuna.map((c) => ({
                    clave: c.nombre,
                    texto: c.nombre,
                    n: c.personas,
                    alElegir: c.nombre === RURAL ? undefined : () => elegir({ tipo: "comuna", nombre: c.nombre }),
                  }))}
                  pie={
                    sinUbicar > 0
                      ? `${fmt(sinUbicar)} personas votan en puestos que aún no están en el mapa (pestaña «Por ubicar»).`
                      : undefined
                  }
                />
              )}
              {vista === "puestos" && (
                <Ranking
                  titulo="Puestos con más personas"
                  filas={puestos.map((p) => ({
                    clave: p.clave,
                    texto: p.nombre,
                    detalle: ubicado(p) ? p.comuna ?? RURAL : "Por ubicar",
                    n: p.personas,
                    alElegir: () => elegir({ tipo: "puesto", clave: p.clave }),
                  }))}
                />
              )}
              {vista === "pendientes" &&
                (pendientes.length === 0 ? (
                  <Vacio>Todos los puestos están en el mapa.</Vacio>
                ) : (
                  <Ranking
                    titulo="Puestos que faltan en el mapa"
                    nota="OpenStreetMap no los tiene. Tóquelo y luego haga clic en el mapa donde queda."
                    filas={pendientes.map((p) => ({
                      clave: p.clave,
                      texto: p.nombre,
                      n: p.personas,
                      alElegir: () => {
                        setSeleccion({ tipo: "puesto", clave: p.clave });
                        setUbicando({ clave: p.clave, punto: null });
                      },
                    }))}
                  />
                ))}
            </>
          )}
        </div>
        <p className="text-[12px] text-faint">
          {fmt(total)} personas con puesto de votación · {puestos.length - pendientes.length} de {puestos.length} puestos en el mapa
        </p>
      </Vidrio>
    </div>
  );
}

function Leyenda() {
  return (
    <div className="absolute bottom-3 left-3 z-[500] rounded-ctl bg-white/90 px-3 py-2 text-[12px] shadow-md">
      <b className="font-semibold">Personas por comuna</b>
      <div className="my-1 flex">
        {ESCALA.map((c) => (
          <i key={c} className="h-2.5 w-7" style={{ background: c }} />
        ))}
      </div>
      <span className="text-muted">menos → más<span className="max-[859px]:hidden"> · ● puesto (tamaño = personas) · borde punteado = sin confirmar</span></span>
    </div>
  );
}

function Ranking({
  titulo,
  nota,
  filas,
  pie,
}: {
  titulo: string;
  nota?: string;
  filas: { clave: string; texto: string; detalle?: string; n: number; alElegir?: () => void }[];
  pie?: string;
}) {
  const max = Math.max(1, ...filas.map((f) => f.n));
  return (
    <section>
      <h2 className="text-[12px] font-bold tracking-[.06em] text-muted uppercase">{titulo}</h2>
      {nota && <p className="mt-1 text-[13px] text-muted">{nota}</p>}
      <ul className="mt-2 flex flex-col">
        {filas.map((f) => (
          <li key={f.clave}>
            <button
              type="button"
              disabled={!f.alElegir}
              onClick={f.alElegir}
              className="grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_70px_44px] items-center gap-2 rounded-[10px] px-2 py-2 text-left text-[14px] transition hover:bg-white hover:shadow-neu-out-sm disabled:cursor-default disabled:hover:bg-transparent disabled:hover:shadow-none"
            >
              <span className="min-w-0">
                <span className="block truncate font-medium">{f.texto}</span>
                {f.detalle && <span className="block truncate text-[12px] text-faint">{f.detalle}</span>}
              </span>
              <BarraAvance pct={(f.n / max) * 100} fina />
              <b className="num text-right font-semibold">{fmt(f.n)}</b>
            </button>
          </li>
        ))}
      </ul>
      {pie && <p className="mt-2 text-[12.5px] text-muted">{pie}</p>}
    </section>
  );
}

function Cabecera({ titulo, sub, alCerrar }: { titulo: string; sub: string; alCerrar: () => void }) {
  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        <h2 className="text-[18px] leading-6 font-bold">{titulo}</h2>
        <p className="text-[13px] text-muted">{sub}</p>
      </div>
      <button type="button" onClick={alCerrar} className={claseBoton("sec", "sm")} aria-label="Volver a la lista">
        Volver
      </button>
    </div>
  );
}

function FichaComuna({
  c,
  puestos,
  alElegir,
  alCerrar,
}: {
  c: ComunaBD & { personas: number };
  puestos: PuestoMapa[];
  alElegir: (s: Seleccion) => void;
  alCerrar: () => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <Cabecera titulo={c.nombre} sub={`${fmt(c.personas)} personas votan en sus puestos`} alCerrar={alCerrar} />
      {c.fuente === "calculada" && (
        <p className="rounded-ctl bg-note px-3 py-2 text-[13px] text-note-ink">
          Este límite no está en OpenStreetMap: se calculó como la zona urbana que no cubren las otras comunas. Por confirmar.
        </p>
      )}
      <Ranking
        titulo={`Puestos de votación (${puestos.length})`}
        filas={puestos.map((p) => ({ clave: p.clave, texto: p.nombre, n: p.personas, alElegir: () => alElegir({ tipo: "puesto", clave: p.clave }) }))}
      />
      {puestos.length === 0 && <Vacio>Aún no hay puestos ubicados en esta comuna.</Vacio>}
    </div>
  );
}

function FichaPuesto({
  p,
  ubicando,
  alUbicar,
  alCancelar,
  alCerrar,
}: {
  p: PuestoMapa;
  ubicando: { punto: [number, number] | null } | null;
  alUbicar: (punto: [number, number] | null) => void;
  alCancelar: () => void;
  alCerrar: () => void;
}) {
  const avisar = useToast();
  const [personas, setPersonas] = useState<PersonaDePuesto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, iniciar] = useTransition();

  useEffect(() => {
    let vigente = true;
    personasDePuesto(p.nombres).then((r) => {
      if (!vigente) return;
      if (r) setPersonas(r);
      else setError("No se pudo cargar la lista.");
    });
    return () => {
      vigente = false;
    };
  }, [p.nombres]);

  const guardar = () =>
    iniciar(async () => {
      if (!ubicando?.punto) return;
      const r = await guardarUbicacionPuesto(p.nombres, ubicando.punto[0], ubicando.punto[1]);
      if (r.ok) {
        alCancelar();
        avisar(`Ubicación guardada${r.comuna ? ` · ${r.comuna}` : " · zona rural"}`);
      } else setError(r.mensaje ?? "No se pudo guardar.");
    });
  const confirmar = () =>
    iniciar(async () => {
      const r = await confirmarUbicacionPuesto(p.nombres);
      if (r.ok) avisar("Ubicación confirmada");
      else setError(r.mensaje ?? "No se pudo guardar.");
    });

  const sub = ubicado(p) ? `${p.comuna ?? RURAL}${p.direccion ? ` · ${p.direccion}` : ""}` : "Aún no está en el mapa";
  return (
    <div className="flex flex-col gap-3">
      <Cabecera titulo={p.nombre} sub={sub} alCerrar={alCerrar} />
      <div className="flex flex-wrap items-center gap-2">
        <Pildora>{p.personas === 1 ? "1 persona vota aquí" : `${fmt(p.personas)} personas votan aquí`}</Pildora>
        {ubicado(p) && <Pildora tono={p.confirmada ? "gris" : "nota"}>{p.confirmada ? "Ubicación confirmada" : "Ubicación de OpenStreetMap, sin confirmar"}</Pildora>}
        {p.nombres.length > 1 && <Pildora>Escrito de {p.nombres.length} formas</Pildora>}
      </div>

      {ubicando ? (
        <div className="flex gap-2">
          <button type="button" className={claseBoton("pri", "sm")} disabled={!ubicando.punto || guardando} onClick={guardar}>
            {guardando ? "Guardando…" : "Guardar ubicación"}
          </button>
          <button type="button" className={claseBoton("sec", "sm")} onClick={alCancelar}>
            Cancelar
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {ubicado(p) && !p.confirmada && (
            <button type="button" className={claseBoton("pri", "sm")} disabled={guardando} onClick={confirmar}>
              Confirmar ubicación
            </button>
          )}
          <button type="button" className={claseBoton("sec", "sm")} onClick={() => alUbicar(ubicado(p) ? [p.lat!, p.lon!] : null)}>
            {ubicado(p) ? "Mover el punto" : "Ubicar en el mapa"}
          </button>
        </div>
      )}
      {error && <p className="text-[13px] text-warn-ink">{error}</p>}

      <section>
        <h3 className="text-[12px] font-bold tracking-[.06em] text-muted uppercase">Quiénes votan aquí</h3>
        {!personas ? (
          <p className="py-4 text-[13px] text-muted">{error ? "" : "Cargando…"}</p>
        ) : (
          <ul className="mt-1 flex flex-col">
            {personas.map((x) => (
              <li key={x.id}>
                <Link href={x.href} className="flex items-baseline justify-between gap-3 rounded-[10px] px-2 py-1.5 text-[13.5px] hover:bg-white hover:shadow-neu-out-sm">
                  <span className="min-w-0 truncate font-medium">{x.nombre}</span>
                  <span className="flex-none text-[12px] text-faint">
                    {x.mesa ? `Mesa ${x.mesa} · ` : ""}
                    {x.lider ?? "Sin líder"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
