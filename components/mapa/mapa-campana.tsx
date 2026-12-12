"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  confirmarUbicacionBarrio,
  confirmarUbicacionBarrios,
  confirmarUbicacionPuesto,
  guardarUbicacionBarrio,
  guardarUbicacionPuesto,
  personasDeBarrio,
  personasDePuesto,
  ubicarBarrioConAsistente,
  type PersonaDePuesto,
} from "@/app/(privado)/mapa/acciones";
import { fmt } from "@/lib/formato";
import { filtroPalabras } from "@/lib/filtros";
import {
  ESCALA,
  RURAL,
  agruparPuestos,
  barrioUbicado,
  buscarLugares,
  filtrarPorReferente,
  personasPorComuna,
  ubicado,
  vivenPorComuna,
  type BarrioBD,
  type ComunaBD,
  type PuestoBD,
  type PorReferente,
  type PuestoMapa,
  type ReferenteMapa,
} from "@/lib/mapa";
import { useToast } from "../toast";
import { BarraAvance, Filtros, IconoBuscar, Pildora, Vacio, Vidrio, claseBoton } from "../ui";
import type { Fondo, Modo, Seleccion, Ubicando } from "./lienzo";

// Leaflet usa el navegador (window): se carga solo en el cliente.
const Lienzo = dynamic(() => import("./lienzo"), {
  ssr: false,
  loading: () => <div className="grid h-full place-items-center text-muted">Cargando el mapa…</div>,
});

type Vista = "comunas" | "barrios" | "puestos" | "pendientes";
type Criterio = "viven" | "votan";

export default function MapaCampana({
  puestos: todosLosPuestos,
  comunas,
  barrios: todosLosBarrios,
  porReferente,
  referentes,
}: {
  puestos: PuestoBD[];
  comunas: ComunaBD[];
  barrios: BarrioBD[];
  porReferente: PorReferente[];
  referentes: ReferenteMapa[];
}) {
  // Filtro por líder: "" = todos. Con un líder, barrios y puestos cuentan solo sus personas.
  const detalle = useRef<HTMLDivElement>(null);
  const mapa = useRef<HTMLDivElement>(null);
  const [lider, setLider] = useState("");
  const liderSel = referentes.find((r) => r.id === lider) ?? null;
  const { barrios, puestos: crudos } = useMemo(
    () => (lider ? filtrarPorReferente(todosLosBarrios, todosLosPuestos, porReferente, lider) : { barrios: todosLosBarrios, puestos: todosLosPuestos }),
    [lider, todosLosBarrios, todosLosPuestos, porReferente],
  );
  const puestos = useMemo(() => agruparPuestos(crudos), [crudos]);
  // Encuadre al elegir un líder: sus barrios y puestos que están en el mapa.
  const enfoque = useMemo(
    () => ({
      clave: lider,
      puntos: lider
        ? [
            ...barrios.filter(barrioUbicado).map((b): [number, number] => [b.lat!, b.lon!]),
            ...puestos.filter(ubicado).map((p): [number, number] => [p.lat!, p.lon!]),
          ]
        : [],
    }),
    [lider, barrios, puestos],
  );
  const [criterio, setCriterio] = useState<Criterio>("viven");
  const [modo, setModo] = useState<Modo>("pines");
  // Capa de calor: por barrio (dónde viven) o por puesto (dónde votan), solo los que están en el mapa.
  const calor = useMemo(
    () =>
      criterio === "viven"
        ? barrios.filter(barrioUbicado).map((b) => ({ lat: b.lat!, lon: b.lon!, peso: b.personas }))
        : puestos.filter(ubicado).map((p) => ({ lat: p.lat!, lon: p.lon!, peso: p.personas })),
    [criterio, barrios, puestos],
  );
  const nombresComunas = useMemo(() => comunas.map((c) => c.nombre), [comunas]);
  const porVoto = useMemo(() => personasPorComuna(puestos, nombresComunas), [puestos, nombresComunas]);
  const porVivienda = useMemo(() => vivenPorComuna(barrios, nombresComunas), [barrios, nombresComunas]);
  const { lista: porComuna, sinUbicar } = criterio === "viven" ? porVivienda : porVoto;
  const comunasConCifra = useMemo(
    () => comunas.map((c) => ({ ...c, personas: porComuna.find((x) => x.nombre === c.nombre)?.personas ?? 0 })),
    [comunas, porComuna],
  );
  // Con un líder: cuántas de sus personas no tienen barrio (o puesto) y no salen en el mapa.
  const sinDato = liderSel
    ? liderSel.personas - (criterio === "viven" ? barrios : puestos).reduce((s, x) => s + x.personas, 0)
    : 0;
  const puestosPendientes = puestos.filter((p) => !ubicado(p));
  const barriosPendientes = barrios.filter((b) => !barrioUbicado(b));
  const [busqueda, setBusqueda] = useState("");
  const [centrado, setCentrado] = useState(0);
  const encontrados = useMemo(() => buscarLugares(barrios, puestos, busqueda), [barrios, puestos, busqueda]);
  const sinPunto = encontrados.barrios.filter((b) => !barrioUbicado(b));
  const sinConfirmar = encontrados.barrios.filter((b) => barrioUbicado(b) && !b.confirmada);
  const sinPuesto = encontrados.puestos.filter((p) => !ubicado(p));
  const puestosPorConfirmar = encontrados.puestos.filter((p) => ubicado(p) && !p.confirmada);
  const totalPendientes = barrios.filter((b) => !barrioUbicado(b) || !b.confirmada).length
    + puestos.filter((p) => !ubicado(p) || !p.confirmada).length;
  const [capas, setCapas] = useState({ comunas: true, barrios: true, puestos: true });
  const [fondo, setFondo] = useState<Fondo>("mapa");
  const [vista, setVista] = useState<Vista>("comunas");
  const [seleccion, setSeleccion] = useState<Seleccion>(null);
  const [ubicando, setUbicando] = useState<Ubicando | null>(null);

  const puestoSel = seleccion?.tipo === "puesto" ? puestos.find((p) => p.clave === seleccion.clave) ?? null : null;
  const barrioSel = seleccion?.tipo === "barrio" ? barrios.find((b) => b.nombre === seleccion.nombre) ?? null : null;
  const comunaSel = seleccion?.tipo === "comuna" ? comunasConCifra.find((c) => c.nombre === seleccion.nombre) ?? null : null;

  useEffect(() => {
    // En pantallas pequeñas los dos paneles están apilados.
    if (ubicando && window.matchMedia("(max-width: 1100px)").matches) {
      mapa.current?.scrollIntoView({ block: "nearest" });
    }
  }, [ubicando]);

  const elegir = (s: Seleccion) => {
    setUbicando(null);
    setSeleccion(s);
    if (s) {
      const capa = s.tipo === "puesto" ? "puestos" : s.tipo === "barrio" ? "barrios" : "comunas";
      setCapas((c) => c[capa] ? c : { ...c, [capa]: true });
    }
  };

  const cantidad = vista === "barrios" ? encontrados.barrios.length
    : vista === "puestos" ? encontrados.puestos.length
    : sinPunto.length + sinConfirmar.length + sinPuesto.length + puestosPorConfirmar.length;
  const buscar = vista === "barrios" ? "Buscar barrio" : vista === "puestos" ? "Buscar puesto o dirección" : "Buscar barrio o puesto";

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_400px] gap-(--gap) max-[1100px]:grid-cols-1">
      <Vidrio className="relative isolate flex h-[calc(100dvh-190px)] min-h-[520px] min-w-0 flex-col overflow-hidden rounded-pane max-[1100px]:h-[62dvh] max-[1100px]:min-h-[420px]">
        <div ref={mapa} className="relative min-h-0 flex-1">
          <Lienzo
            centrado={centrado}
            fondo={fondo}
            comunas={comunasConCifra}
            puestos={puestos}
            barrios={barrios}
            capas={capas}
            modo={modo}
            calor={calor}
            enfoque={enfoque}
            seleccion={seleccion}
            ubicando={ubicando}
            alSeleccionar={elegir}
            alElegirPunto={(punto) => setUbicando((u) => (u ? { ...u, punto } : u))}
          />
          {!ubicando && <div className={seleccion ? "max-[1100px]:hidden" : ""}><Leyenda criterio={criterio} modo={modo} /></div>}
          {seleccion && (!ubicando || ubicando.punto) && (
            <button type="button" className="absolute right-3 bottom-8 z-[510] hidden max-w-[55%] cursor-pointer truncate rounded-ctl bg-brand px-3 py-2 text-[13px] font-semibold text-white shadow-md max-[1100px]:block"
              onClick={() => {
                detalle.current?.focus({ preventScroll: true });
                detalle.current?.scrollIntoView({ block: "start" });
              }}>
              {ubicando ? "Revisar punto" : "Ver ficha"} ↓
            </button>
          )}
          {ubicando && (
            <div role="status" className="pointer-events-none absolute top-3 right-3 left-14 z-[500] rounded-ctl bg-ink/90 px-3 py-2 text-[13px] text-white shadow-lg">
              {ubicando.punto
                ? "Arrastre el punto para ajustarlo y pulse «Guardar ubicación»."
                : `Haga clic en el mapa donde queda el ${ubicando.tipo === "barrio" ? "barrio" : "puesto"}.`}
            </div>
          )}
        </div>
        <div className="order-first flex flex-wrap items-center gap-2 bg-glass p-2">
          <button type="button" className="mr-auto flex cursor-pointer items-center gap-1.5 rounded-ctl px-2 py-2 text-[13px] font-semibold text-brand hover:bg-white"
            title="Centrar el mapa" aria-label="Centrar el mapa"
            onClick={() => setCentrado((n) => n + 1)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <circle cx="12" cy="12" r="7.5" /><circle cx="12" cy="12" r="2" /><path d="M12 1v4m0 14v4M1 12h4m14 0h4" />
            </svg>
            <span className="max-[560px]:hidden">Centrar</span>
          </button>
          {modo === "calor" && (
            <Botonera
              etiqueta="Calor según"
              valor={criterio}
              alCambiar={setCriterio}
              opciones={[
                ["viven", "Dónde viven"],
                ["votan", "Dónde votan"],
              ]}
            />
          )}
          <Botonera
            etiqueta="Cómo ver barrios y puestos"
            valor={modo}
            alCambiar={setModo}
            opciones={[
              ["pines", "Pines"],
              ["calor", "Calor"],
            ]}
          />
          <Botonera
            etiqueta="Fondo del mapa"
            valor={fondo}
            alCambiar={setFondo}
            opciones={[
              ["mapa", "Mapa"],
              ["satelite", "Satélite"],
            ]}
          />
        </div>
      </Vidrio>

      <Vidrio fuerte className="flex max-h-[calc(100dvh-190px)] min-h-[520px] min-w-0 flex-col gap-3 overflow-hidden rounded-pane p-4 max-[1100px]:max-h-none">
        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-bold tracking-[.06em] text-muted uppercase">Líder</span>
          <select
            aria-label="Líder"
            value={lider}
            onChange={(e) => {
              setLider(e.target.value);
              setBusqueda("");
              elegir(null);
            }}
            className={`h-[42px] cursor-pointer rounded-ctl px-3 text-[14px] text-ink outline-none focus:ring-2 focus:ring-brand-2/55 ${lider ? "bg-brand-2/15 font-semibold" : "bg-neu shadow-neu-in"}`}
          >
            <option value="">Todos los líderes</option>
            {referentes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.nombre} ({fmt(r.personas)})
              </option>
            ))}
          </select>
        </label>
        {liderSel && (
          <p className="-mt-1 flex items-center justify-between gap-2 text-[13px] text-muted">
            <span>Solo las {fmt(liderSel.personas)} personas de {liderSel.nombre}.</span>
            <button type="button" className={claseBoton("sec", "sm")} onClick={() => { setLider(""); setBusqueda(""); elegir(null); }}>
              Ver todos
            </button>
          </p>
        )}
        <div className="flex flex-wrap gap-2" role="group" aria-label="Capas del mapa">
          {(
            [
              ["comunas", "Comunas"],
              ["barrios", "Barrios"],
              ["puestos", "Puestos de votación"],
            ] as const
          ).filter(([k]) => modo !== "calor" || k === "comunas").map(([k, t]) => (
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

        <div ref={detalle} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto pr-1 max-[1100px]:overflow-visible" key={seleccion ? "detalle" : "lista"}>
          {seleccion && (
            <button type="button" onClick={() => mapa.current?.scrollIntoView({ block: "start" })}
              className="mb-2 hidden cursor-pointer text-[13px] font-semibold text-brand max-[1100px]:block">↑ Ver mapa</button>
          )}
          {puestoSel ? (
            <FichaLugar
              key={`p-${puestoSel.clave}`}
              tipo="puesto"
              titulo={puestoSel.nombre}
              sub={ubicado(puestoSel) ? `${puestoSel.comuna ?? RURAL}${puestoSel.direccion ? ` · ${puestoSel.direccion}` : ""}` : "Aún no está en el mapa"}
              personas={puestoSel.personas}
              ubicadoYa={ubicado(puestoSel)}
              confirmada={puestoSel.confirmada}
              etiquetaFuente="Ubicación de OpenStreetMap, sin confirmar"
              variantes={puestoSel.nombres.length}
              cargar={() => personasDePuesto(puestoSel.nombres)}
              soloDe={lider}
              ubicando={ubicando?.tipo === "puesto" && ubicando.clave === puestoSel.clave ? ubicando : null}
              alUbicar={(punto) => setUbicando({ tipo: "puesto", clave: puestoSel.clave, punto })}
              alCancelar={() => setUbicando(null)}
              alCerrar={() => elegir(null)}
              guardar={(lat, lon) => guardarUbicacionPuesto(puestoSel.nombres, lat, lon)}
              confirmar={() => confirmarUbicacionPuesto(puestoSel.nombres)}
            />
          ) : barrioSel ? (
            <FichaLugar
              key={`b-${barrioSel.nombre}`}
              tipo="barrio"
              titulo={barrioSel.nombre}
              sub={lugarDeBarrio(barrioSel)}
              personas={barrioSel.personas}
              ubicadoYa={barrioUbicado(barrioSel)}
              confirmada={barrioSel.confirmada}
              etiquetaFuente="Punto propuesto, sin confirmar"
              nota={barrioSel.nota}
              variantes={barrioSel.nombres.length}
              cargar={() => personasDeBarrio(barrioSel.nombres)}
              soloDe={lider}
              ubicando={ubicando?.tipo === "barrio" && ubicando.clave === barrioSel.nombre ? ubicando : null}
              alUbicar={(punto) => setUbicando({ tipo: "barrio", clave: barrioSel.nombre, punto })}
              alCancelar={() => setUbicando(null)}
              alCerrar={() => elegir(null)}
              guardar={(lat, lon) => guardarUbicacionBarrio(barrioSel.nombre, lat, lon)}
              confirmar={() => confirmarUbicacionBarrio(barrioSel.nombre)}
              conAsistente={ASISTENTE_EN_MAPA && !barrioSel.confirmada ? () => ubicarBarrioConAsistente(barrioSel.nombre) : undefined}
            />
          ) : comunaSel ? (
            <FichaComuna
              c={comunaSel}
              criterio={criterio}
              barrios={barrios.filter((b) => b.comuna === comunaSel.nombre)}
              puestos={puestos.filter((p) => ubicado(p) && p.comuna === comunaSel.nombre)}
              alElegir={elegir}
              alCerrar={() => elegir(null)}
            />
          ) : (
            <>
              <Filtros
                etiqueta="Qué ver en la lista"
                valor={vista}
                alCambiar={(v) => { setVista(v); setBusqueda(""); }}
                opciones={[
                  ["comunas", "Comunas"],
                  ["barrios", "Barrios"],
                  ["puestos", "Puestos"],
                  ["pendientes", `Por ubicar o confirmar (${totalPendientes})`],
                ]}
                className="mb-3 grid! grid-cols-2"
              />
              {vista !== "comunas" && (
                <label className="mb-3 flex h-[42px] items-center gap-2 rounded-ctl bg-neu px-3 text-muted shadow-neu-in transition focus-within:ring-2 focus-within:ring-brand-2/55">
                  <IconoBuscar />
                  <input
                    type="search"
                    value={busqueda}
                    onChange={(e) => setBusqueda(e.target.value)}
                    placeholder={buscar}
                    aria-label={buscar}
                    className="min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-faint"
                  />
                </label>
              )}
              {vista !== "comunas" && (
                <p role="status" className="mb-3 text-[13px] text-muted">
                  {cantidad ? `${fmt(cantidad)} ${cantidad === 1 ? "resultado" : "resultados"}`
                    : busqueda.trim() ? "No hay coincidencias. Pruebe con otro nombre."
                    : vista === "pendientes" ? "Todo está en el mapa y confirmado." : "No hay lugares para mostrar."}
                </p>
              )}
              {vista === "comunas" && (
                <>
                  <Filtros
                    etiqueta="Contar a las personas por"
                    valor={criterio}
                    alCambiar={setCriterio}
                    opciones={[
                      ["viven", "Dónde viven"],
                      ["votan", "Dónde votan"],
                    ]}
                    className="mb-3"
                  />
                  <Ranking
                    titulo={criterio === "viven" ? "Personas por comuna (según su barrio)" : "Personas por comuna (según su puesto)"}
                    filas={porComuna.map((c) => ({
                      clave: c.nombre,
                      texto: c.nombre,
                      n: c.personas,
                      alElegir: c.nombre === RURAL ? undefined : () => elegir({ tipo: "comuna", nombre: c.nombre }),
                    }))}
                    pie={
                      [
                        sinDato > 0 ? `${fmt(sinDato)} de sus personas no tienen ${criterio === "viven" ? "barrio" : "puesto de votación"} registrado.` : "",
                        sinUbicar > 0
                        ? `${fmt(sinUbicar)} personas ${criterio === "viven" ? "viven en barrios" : "votan en puestos"} que aún no están en el mapa (pestaña «Por ubicar»).`
                        : "",
                      ]
                        .filter(Boolean)
                        .join(" ") || undefined
                    }
                  />
                </>
              )}
              {vista === "barrios" && cantidad > 0 && (
                <Ranking
                  titulo="Barrios con más personas"
                  filas={encontrados.barrios.map((b) => ({
                    clave: b.nombre,
                    texto: b.nombre,
                    detalle: lugarDeBarrio(b),
                    n: b.personas,
                    alElegir: () => elegir({ tipo: "barrio", nombre: b.nombre }),
                  }))}
                />
              )}
              {vista === "puestos" && cantidad > 0 && (
                <Ranking
                  titulo="Puestos con más personas"
                  filas={encontrados.puestos.map((p) => ({
                    clave: p.clave,
                    texto: p.nombre,
                    detalle: ubicado(p) ? p.comuna ?? RURAL : "Por ubicar",
                    n: p.personas,
                    alElegir: () => elegir({ tipo: "puesto", clave: p.clave }),
                  }))}
                />
              )}
              {vista === "pendientes" && (
                <div className="flex flex-col gap-5">
                  {ASISTENTE_EN_MAPA && <UbicarConAsistente pendientes={barriosPendientes} />}
                  {sinConfirmar.length > 0 && (
                    <PorConfirmar
                      total={sinConfirmar.length}
                      barrios={sinConfirmar}
                      alElegir={(nombre) => elegir({ tipo: "barrio", nombre })}
                    />
                  )}
                  {sinPunto.length > 0 && (
                    <Ranking
                      titulo={`Barrios sin ubicar (${sinPunto.length})`}
                      nota={ASISTENTE_EN_MAPA ? "Tóquelo para ubicarlo usted con un clic, o pídale al asistente." : "Tóquelo y luego haga clic en el mapa donde queda."}
                      filas={sinPunto.map((b) => ({
                        clave: b.nombre,
                        texto: b.nombre,
                        detalle: b.nota?.startsWith("No encontrado") ? "El asistente no lo encontró" : undefined,
                        n: b.personas,
                        alElegir: () => elegir({ tipo: "barrio", nombre: b.nombre }),
                      }))}
                    />
                  )}
                  {puestosPorConfirmar.length > 0 && (
                    <Ranking
                      titulo={`Puestos por confirmar (${puestosPorConfirmar.length})`}
                      filas={puestosPorConfirmar.map((p) => ({
                        clave: p.clave, texto: p.nombre, detalle: p.direccion ?? p.comuna ?? RURAL,
                        n: p.personas, alElegir: () => elegir({ tipo: "puesto", clave: p.clave }),
                      }))}
                    />
                  )}
                  {sinPuesto.length > 0 && (
                    <Ranking
                      titulo={`Puestos sin ubicar (${sinPuesto.length})`}
                      nota="OpenStreetMap no los tiene. Tóquelo y luego haga clic en el mapa donde queda."
                      filas={sinPuesto.map((p) => ({
                        clave: p.clave,
                        texto: p.nombre,
                        n: p.personas,
                        alElegir: () => {
                          setSeleccion({ tipo: "puesto", clave: p.clave });
                          setUbicando({ tipo: "puesto", clave: p.clave, punto: null });
                        },
                      }))}
                    />
                  )}
                </div>
              )}
            </>
          )}
        </div>
        <p className="text-[12px] text-faint">
          {barrios.length - barriosPendientes.length} de {barrios.length} barrios y {puestos.length - puestosPendientes.length} de {puestos.length} puestos en el
          mapa
        </p>
      </Vidrio>
    </div>
  );
}

/** "Comuna 4", "Comuna 4 · sin punto en el mapa", "Zona rural" o "Por ubicar" (+ "sin confirmar"). */
function lugarDeBarrio(b: BarrioBD) {
  const sinConfirmar = !b.confirmada && (b.comuna || barrioUbicado(b)) ? " · sin confirmar" : "";
  if (b.comuna) return `${b.comuna}${barrioUbicado(b) ? "" : " · sin punto en el mapa"}${sinConfirmar}`;
  if (barrioUbicado(b)) return `${RURAL}${sinConfirmar}`;
  return "Por ubicar";
}

/** Grupo de botones sobre el mapa (fondo, pines/calor, viven/votan). */
function Botonera<T extends string>({
  etiqueta,
  valor,
  alCambiar,
  opciones,
}: {
  etiqueta: string;
  valor: T;
  alCambiar: (v: T) => void;
  opciones: [T, string][];
}) {
  return (
    <div role="group" aria-label={etiqueta} className="flex rounded-ctl bg-white/95 p-1 shadow-md">
      {opciones.map(([k, t]) => (
        <button
          key={k}
          type="button"
          aria-pressed={valor === k}
          onClick={() => alCambiar(k)}
          className={`cursor-pointer rounded-[10px] px-3 py-1.5 text-[13px] max-[560px]:px-2 max-[560px]:text-[12px] font-semibold transition ${valor === k ? "bg-brand text-white" : "text-muted hover:text-ink"}`}
        >
          {t}
        </button>
      ))}
    </div>
  );
}

function Leyenda({ criterio, modo }: { criterio: Criterio; modo: Modo }) {
  if (modo === "calor")
    return (
      <div className="pointer-events-none absolute bottom-7 left-3 z-[500] max-w-[calc(100%-24px)] rounded-ctl bg-white/90 px-3 py-2 text-[12px] shadow-md">
        <b className="font-semibold">Dónde hay más personas ({criterio === "viven" ? "dónde viven" : "dónde votan"})</b>
        <div className="my-1 h-2.5 w-48" style={{ background: "linear-gradient(90deg, #48a733, #f2b233, #e8431e)" }} />
        <span className="text-muted">pocas → muchas</span>
      </div>
    );
  return (
    <div className="pointer-events-none absolute bottom-7 left-3 z-[500] max-w-[calc(100%-24px)] rounded-ctl bg-white/90 px-3 py-2 text-[12px] shadow-md">
      <b className="font-semibold">Personas por comuna ({criterio === "viven" ? "dónde viven" : "dónde votan"})</b>
      <div className="my-1 flex">
        {ESCALA.map((c) => (
          <i key={c} className="h-2.5 w-7" style={{ background: c }} />
        ))}
      </div>
      <span className="text-muted">
        menos → más
        <span className="max-[859px]:hidden">
          {" "}
          · verde claro = barrio · oscuro = puesto · borde punteado = sin confirmar
        </span>
      </span>
    </div>
  );
}

/** Botones del asistente en el mapa: ocultos para no gastar créditos (pedido del desarrollador, 2026-12-07). */
const ASISTENTE_EN_MAPA = false;

/** Pide al asistente que ubique, uno por uno, los barrios que faltan. Se puede detener. */
function UbicarConAsistente({ pendientes }: { pendientes: BarrioBD[] }) {
  const avisar = useToast();
  // Los que el asistente ya intentó y no encontró no se vuelven a pedir en bloque.
  // Primero los que no tienen ni comuna; después los que tienen comuna pero no punto.
  const cola = pendientes
    .filter((b) => !b.nota?.startsWith("No encontrado"))
    .sort((a, b) => Number(a.comuna !== null) - Number(b.comuna !== null) || b.personas - a.personas);
  const [corriendo, setCorriendo] = useState(false);
  const [progreso, setProgreso] = useState<{ hechos: number; total: number; ubicados: number; usd: number; actual: string } | null>(null);
  const parar = useRef(false);

  if (cola.length === 0 && !progreso) return null;

  async function correr() {
    parar.current = false;
    setCorriendo(true);
    const lista = cola.map((b) => b.nombre);
    let ubicados = 0;
    let usd = 0;
    for (let i = 0; i < lista.length; i++) {
      if (parar.current) break;
      setProgreso({ hechos: i, total: lista.length, ubicados, usd, actual: lista[i]! });
      const r = await ubicarBarrioConAsistente(lista[i]!);
      if (r.ok) ubicados++;
      usd += r.gasto?.usd ?? 0;
      setProgreso({ hechos: i + 1, total: lista.length, ubicados, usd, actual: "" });
    }
    setCorriendo(false);
    avisar(`El asistente ubicó ${ubicados} barrios. Revíselos en «Barrios por confirmar».`);
  }

  return (
    <section className="rounded-card bg-note px-4 py-3 text-note-ink">
      <h2 className="text-[14px] font-bold">Ubicar barrios con el asistente</h2>
      <p className="mt-1 text-[13px]">
        Busca cada barrio en internet y en OpenStreetMap y propone dónde queda, con sus fuentes. Usted confirma o mueve cada punto. Solo
        se envían nombres de lugares, nunca datos de personas.
      </p>
      {progreso && (
        <div className="mt-2 text-[13px]">
          <BarraAvance pct={(progreso.hechos / Math.max(1, progreso.total)) * 100} fina />
          <p className="mt-1">
            {progreso.hechos} de {progreso.total} · ubicados {progreso.ubicados} · costo aprox. US${progreso.usd.toFixed(2)}
            {progreso.actual ? ` · buscando «${progreso.actual}»…` : ""}
          </p>
        </div>
      )}
      <div className="mt-2">
        {corriendo ? (
          <button type="button" className={claseBoton("sec", "sm")} onClick={() => (parar.current = true)}>
            Detener
          </button>
        ) : (
          cola.length > 0 && (
            <button type="button" className={claseBoton("pri", "sm")} onClick={correr}>
              Ubicar {cola.length} barrios
            </button>
          )
        )}
      </div>
    </section>
  );
}

/** Barrios con punto propuesto: se pueden abrir uno por uno o marcar varios y confirmarlos juntos. */
function PorConfirmar({ total, barrios, alElegir }: { total: number; barrios: BarrioBD[]; alElegir: (nombre: string) => void }) {
  const avisar = useToast();
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [guardando, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // Solo cuentan los marcados que siguen en la lista (el buscador puede ocultar algunos).
  const elegidos = barrios.filter((b) => marcados.has(b.nombre)).map((b) => b.nombre);
  const todos = barrios.length > 0 && elegidos.length === barrios.length;
  const cambiar = (nombre: string) =>
    setMarcados((m) => {
      const n = new Set(m);
      if (n.has(nombre)) n.delete(nombre);
      else n.add(nombre);
      return n;
    });

  return (
    <section>
      <h2 className="text-[12px] font-bold tracking-[.06em] text-muted uppercase">Barrios por confirmar ({total})</h2>
      <p className="mt-1 text-[13px] text-muted">
        Puntos propuestos (sin confirmar). Toque un barrio para verlo en el mapa y moverlo si hace falta, o marque los que ya revisó y
        confírmelos juntos.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="flex cursor-pointer items-center gap-2 px-2 text-[13px]">
          <input
            type="checkbox"
            checked={todos}
            onChange={() => setMarcados(todos ? new Set() : new Set(barrios.map((b) => b.nombre)))}
            className="size-4 accent-[#214820]"
          />
          Marcar todos
        </label>
        <button
          type="button"
          className={claseBoton("pri", "sm")}
          disabled={elegidos.length === 0 || guardando}
          onClick={() =>
            iniciar(async () => {
              setError(null);
              const r = await confirmarUbicacionBarrios(elegidos).catch(() => null);
              if (!r) {
                setError("Se perdió la conexión. Recargue el mapa para comprobar las ubicaciones.");
                return;
              }
              if (!r.ok) {
                setError(r.mensaje ?? "No se pudo guardar.");
                return;
              }
              setMarcados(new Set());
              avisar(`${r.confirmados} ${r.confirmados === 1 ? "barrio confirmado" : "barrios confirmados"}`);
            })
          }
        >
          {guardando ? "Confirmando…" : elegidos.length ? `Confirmar ${elegidos.length} ${elegidos.length === 1 ? "barrio" : "barrios"}` : "Confirmar marcados"}
        </button>
      </div>
      {error && <p className="mt-1 text-[13px] text-warn-ink">{error}</p>}
      <ul className="mt-2 flex flex-col">
        {barrios.map((b) => (
          <li key={b.nombre} className="grid grid-cols-[28px_minmax(0,1fr)_44px] items-center gap-1 rounded-[10px] px-1 hover:bg-white hover:shadow-neu-out-sm">
            <input
              type="checkbox"
              checked={marcados.has(b.nombre)}
              onChange={() => cambiar(b.nombre)}
              aria-label={`Marcar ${b.nombre}`}
              className="mx-auto size-4 cursor-pointer accent-[#214820]"
            />
            <button type="button" onClick={() => alElegir(b.nombre)} className="min-w-0 cursor-pointer py-2 text-left text-[14px]">
              <span className="block truncate font-medium">{b.nombre}</span>
              <span className="block truncate text-[12px] text-faint">{b.comuna ?? RURAL}</span>
            </button>
            <b className="num pr-2 text-right font-semibold">{fmt(b.personas)}</b>
          </li>
        ))}
      </ul>
    </section>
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
  criterio,
  barrios,
  puestos,
  alElegir,
  alCerrar,
}: {
  c: ComunaBD & { personas: number };
  criterio: Criterio;
  barrios: BarrioBD[];
  puestos: PuestoMapa[];
  alElegir: (s: Seleccion) => void;
  alCerrar: () => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <Cabecera
        titulo={c.nombre}
        sub={`${fmt(c.personas)} personas ${criterio === "viven" ? "viven en sus barrios" : "votan en sus puestos"}`}
        alCerrar={alCerrar}
      />
      {c.fuente === "calculada" && (
        <p className="rounded-ctl bg-note px-3 py-2 text-[13px] text-note-ink">
          Este límite no está en OpenStreetMap: se calculó como la zona urbana que no cubren las otras comunas. Por confirmar.
        </p>
      )}
      <Ranking
        titulo={`Barrios (${barrios.length})`}
        filas={barrios.map((b) => ({ clave: b.nombre, texto: b.nombre, detalle: barrioUbicado(b) ? undefined : "sin punto en el mapa", n: b.personas, alElegir: () => alElegir({ tipo: "barrio", nombre: b.nombre }) }))}
      />
      <Ranking
        titulo={`Puestos de votación (${puestos.length})`}
        filas={puestos.map((p) => ({ clave: p.clave, texto: p.nombre, n: p.personas, alElegir: () => alElegir({ tipo: "puesto", clave: p.clave }) }))}
      />
      {barrios.length + puestos.length === 0 && <Vacio>Aún no hay barrios ni puestos ubicados en esta comuna.</Vacio>}
    </div>
  );
}

type Res = { ok: boolean; mensaje?: string; comuna?: string | null };

function FichaLugar({
  tipo,
  titulo,
  sub,
  personas: n,
  ubicadoYa,
  confirmada,
  etiquetaFuente,
  nota,
  variantes,
  cargar,
  soloDe,
  ubicando,
  alUbicar,
  alCancelar,
  alCerrar,
  guardar,
  confirmar,
  conAsistente,
}: {
  tipo: "puesto" | "barrio";
  titulo: string;
  sub: string;
  personas: number;
  ubicadoYa: boolean;
  confirmada: boolean;
  etiquetaFuente: string;
  nota?: string | null;
  variantes: number;
  cargar: () => Promise<PersonaDePuesto[] | null>;
  /** Id del líder elegido en el mapa: la lista muestra solo sus personas. */
  soloDe: string;
  ubicando: { punto: [number, number] | null } | null;
  alUbicar: (punto: [number, number] | null) => void;
  alCancelar: () => void;
  alCerrar: () => void;
  guardar: (lat: number, lon: number) => Promise<Res>;
  confirmar: () => Promise<Res>;
  conAsistente?: () => Promise<Res>;
}) {
  const avisar = useToast();
  const [personas, setPersonas] = useState<PersonaDePuesto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, iniciar] = useTransition();
  const cargarRef = useRef(cargar);
  const [intento, setIntento] = useState(0);
  const [falloLista, setFalloLista] = useState(false);
  const [texto, setTexto] = useState("");
  const deLugar = personas?.filter((x) => !soloDe || x.referentes.includes(soloDe)) ?? [];
  const coincide = filtroPalabras(texto);
  const visibles = deLugar.filter((x) => coincide(x.nombre, x.lider, tipo === "puesto" && x.mesa ? `Mesa ${x.mesa}` : null));

  useEffect(() => {
    let vigente = true;
    cargarRef.current().catch(() => null).then((r) => {
      if (!vigente) return;
      if (r) setPersonas(r);
      else setFalloLista(true);
    });
    return () => {
      vigente = false;
    };
  }, [intento]);

  const verbo = tipo === "barrio" ? (n === 1 ? "persona vive aquí" : "personas viven aquí") : n === 1 ? "persona vota aquí" : "personas votan aquí";
  const correr = (accion: () => Promise<Res>, exito: (r: Res) => string) =>
    iniciar(async () => {
      setError(null);
      const r = await accion().catch((): Res => ({ ok: false, mensaje: "No se pudo comprobar el cambio. Recargue el mapa antes de repetirlo." }));
      if (r.ok) avisar(exito(r));
      else setError(r.mensaje ?? "No se pudo guardar.");
    });

  return (
    <div className="flex flex-col gap-3">
      <Cabecera titulo={titulo} sub={sub} alCerrar={alCerrar} />
      <div className="flex flex-wrap items-center gap-2">
        <Pildora>
          {fmt(n)} {verbo}
        </Pildora>
        {ubicadoYa && <Pildora tono={confirmada ? "gris" : "nota"}>{confirmada ? "Ubicación confirmada" : etiquetaFuente}</Pildora>}
        {variantes > 1 && <Pildora>Escrito de {variantes} formas</Pildora>}
      </div>
      {nota && !confirmada && <p className="rounded-ctl bg-white/70 px-3 py-2 text-[12.5px] break-words text-muted">{nota}</p>}

      {ubicando ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={claseBoton("pri", "sm")}
            disabled={!ubicando.punto || guardando}
            onClick={() =>
              correr(
                async () => {
                  const r = await guardar(ubicando.punto![0], ubicando.punto![1]);
                  if (r.ok) alCancelar();
                  return r;
                },
                (r) => `Ubicación guardada · ${r.comuna ?? "zona rural"}`,
              )
            }
          >
            {guardando ? "Guardando…" : "Guardar ubicación"}
          </button>
          <button type="button" className={claseBoton("sec", "sm")} onClick={alCancelar}>
            Cancelar
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {ubicadoYa && !confirmada && (
            <button type="button" className={claseBoton("pri", "sm")} disabled={guardando} onClick={() => correr(confirmar, () => "Ubicación confirmada")}>
              Confirmar ubicación
            </button>
          )}
          <button type="button" className={claseBoton("sec", "sm")} disabled={guardando} onClick={() => alUbicar(null)}>
            {ubicadoYa ? "Mover el punto" : "Ubicar en el mapa"}
          </button>
          {conAsistente && (
            <button
              type="button"
              className={claseBoton("sec", "sm")}
              disabled={guardando}
              onClick={() => correr(conAsistente, (r) => `El asistente lo ubicó · ${r.comuna ?? "zona rural"} · revíselo`)}
            >
              {guardando ? "Buscando…" : ubicadoYa ? "Pedir otra propuesta" : "Pedir al asistente"}
            </button>
          )}
        </div>
      )}
      {error && <p className="text-[13px] text-warn-ink">{error}</p>}

      <section>
        <h3 className="text-[12px] font-bold tracking-[.06em] text-muted uppercase">{tipo === "barrio" ? "Quiénes viven aquí" : "Quiénes votan aquí"}</h3>
        {deLugar.length > 8 && (
          <div className="my-2">
            <input type="search" aria-label="Filtrar personas del lugar" placeholder={tipo === "puesto" ? "Nombre, líder o mesa" : "Nombre o líder"}
              value={texto} onChange={(e) => setTexto(e.target.value)}
              className="h-[42px] w-full rounded-ctl bg-neu px-3 text-[14px] shadow-neu-in" />
            <p role="status" className="mt-1 text-[12px] text-muted">{visibles.length} de {deLugar.length} personas</p>
          </div>
        )}
        {!personas ? (
          <div className="py-4 text-[13px] text-muted" role="status">
            {falloLista ? <>No se pudo cargar la lista. <button className="cursor-pointer font-semibold text-brand underline" type="button" onClick={() => {
              setFalloLista(false);
              setIntento((i) => i + 1);
            }}>Reintentar</button></> : "Cargando…"}
          </div>
        ) : (
          <ul className="mt-1 flex flex-col">
            {visibles.map((x) => (
              <li key={x.id}>
                <Link href={x.href} prefetch={false} className="flex flex-wrap items-baseline justify-between gap-x-3 rounded-[10px] px-2 py-1.5 text-[13.5px] hover:bg-white hover:shadow-neu-out-sm">
                  <span className="min-w-0 truncate font-medium">{x.nombre}</span>
                  <span className="min-w-0 truncate text-[12px] text-faint">
                    {tipo === "puesto" && x.mesa ? `Mesa ${x.mesa} · ` : ""}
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
