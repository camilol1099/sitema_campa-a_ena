"use client";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { CapaCalor, type PuntoCalor } from "./calor";
import { barrioUbicado, colorPorCantidad, radioPorCantidad, ubicado, type BarrioBD, type ComunaBD, type PuestoMapa } from "@/lib/mapa";

// Mapa de OpenStreetMap con Leaflet. Solo dibuja: el estado vive en MapaCampana.

export type Seleccion =
  | { tipo: "puesto"; clave: string }
  | { tipo: "comuna"; nombre: string }
  | { tipo: "barrio"; nombre: string }
  | null;

/** Lo que se está ubicando o moviendo: un puesto (por su clave) o un barrio (por su nombre). */
export type Ubicando = { tipo: "puesto" | "barrio"; clave: string; punto: [number, number] | null };

export type Fondo = "mapa" | "satelite";

/** Cómo se muestran barrios y puestos: pines o capa de calor. */
export type Modo = "pines" | "calor";

type Props = {
  centrado: number;
  /** Fondo del mapa: calles (OpenStreetMap) o satélite (Esri). */
  fondo: Fondo;
  comunas: (ComunaBD & { personas: number })[];
  puestos: PuestoMapa[];
  barrios: BarrioBD[];
  capas: { comunas: boolean; puestos: boolean; barrios: boolean };
  modo: Modo;
  /** Puntos de la capa de calor (barrios o puestos, según «dónde viven / dónde votan»). */
  calor: PuntoCalor[];
  /** Al cambiar `clave` (el líder elegido), el mapa encuadra estos puntos; sin puntos, vuelve a toda la ciudad. */
  enfoque: { clave: string; puntos: [number, number][] };
  seleccion: Seleccion;
  /** Modo de ubicar o mover: muestra un punto que se puede arrastrar. */
  ubicando: Ubicando | null;
  alSeleccionar: (s: Seleccion) => void;
  alElegirPunto: (p: [number, number]) => void;
};

const CENTRO: L.LatLngExpression = [10.468, -73.255];
const VERDE = "#214820";

const escapar = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export default function Lienzo({ centrado, fondo, comunas, puestos, barrios, capas, modo, calor, enfoque, seleccion, ubicando, alSeleccionar, alElegirPunto }: Props) {
  const caja = useRef<HTMLDivElement>(null);
  const [falloFondo, setFalloFondo] = useState<Fondo | null>(null);
  const mapa = useRef<L.Map | null>(null);
  const capaComunas = useRef<L.LayerGroup | null>(null);
  const fondos = useRef<Record<Fondo, L.Layer> | null>(null);
  const capaPuestos = useRef<L.LayerGroup | null>(null);
  const capaBarrios = useRef<L.LayerGroup | null>(null);
  const capaUbicar = useRef<L.LayerGroup | null>(null);
  const capaCalor = useRef<CapaCalor | null>(null);
  // Funciones más recientes, para los eventos de Leaflet (que se registran una vez).
  const cb = useRef({ alSeleccionar, alElegirPunto, ubicando });
  useEffect(() => {
    cb.current = { alSeleccionar, alElegirPunto, ubicando };
  });

  // Crear el mapa una sola vez.
  useEffect(() => {
    if (!caja.current || mapa.current) return;
    const m = L.map(caja.current, { zoomControl: true, attributionControl: true, minZoom: 9, maxZoom: 19 }).setView(CENTRO, 13);
    fondos.current = {
      mapa: L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }),
      // Satélite de Esri (World Imagery) con los nombres de lugares encima.
      satelite: L.layerGroup([
        L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
          maxZoom: 19,
          attribution: "Esri, Vantor, Earthstar Geographics, and the GIS User Community",
        }),
        L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", {
          maxZoom: 19,
        }),
      ]),
    };
    capaComunas.current = L.layerGroup().addTo(m);
    capaCalor.current = new CapaCalor();
    capaBarrios.current = L.layerGroup().addTo(m);
    capaPuestos.current = L.layerGroup().addTo(m);
    capaUbicar.current = L.layerGroup().addTo(m);
    m.on("click", (e: L.LeafletMouseEvent) => {
      if (cb.current.ubicando) cb.current.alElegirPunto([e.latlng.lat, e.latlng.lng]);
    });
    mapa.current = m;
    const observador = new ResizeObserver(() => m.invalidateSize({ pan: false }));
    observador.observe(caja.current);
    return () => {
      observador.disconnect();
      m.remove();
      mapa.current = null;
    };
  }, []);

  // Fondo: calles o satélite.
  useEffect(() => {
    const m = mapa.current;
    const f = fondos.current;
    if (!m || !f) return;
    const otro: Fondo = fondo === "mapa" ? "satelite" : "mapa";
    m.removeLayer(f[otro]);
    const activa = f[fondo];
    const base = (activa instanceof L.LayerGroup ? activa.getLayers()[0] : activa) as L.TileLayer;
    const comprobar = () => {
      const cargadas = base.getContainer()?.querySelector(".leaflet-tile-loaded");
      setFalloFondo(cargadas ? null : fondo);
    };
    base.on("load", comprobar);
    activa.addTo(m);
    // El fondo va debajo de comunas, barrios y puestos.
    (f[fondo] as L.Layer & { bringToBack?: () => void }).bringToBack?.();
    m.getContainer().classList.toggle("mapa-satelite", fondo === "satelite");
    return () => { base.off("load", comprobar); };
  }, [fondo]);

  // Comunas: color según personas.
  useEffect(() => {
    const g = capaComunas.current;
    if (!g) return;
    g.clearLayers();
    if (!capas.comunas) return;
    const max = Math.max(0, ...comunas.map((c) => c.personas));
    for (const c of comunas) {
      const sel = seleccion?.tipo === "comuna" && seleccion.nombre === c.nombre;
      const capa = L.geoJSON(c.geometria, {
        style: {
          color: VERDE,
          weight: sel ? 3 : 1.4,
          dashArray: c.fuente === "calculada" ? "6 5" : undefined,
          fillColor: colorPorCantidad(c.personas, max),
          // Sobre el satélite, más transparente para que se vean las casas.
          // Con la capa de calor, casi sin relleno para que se vean las manchas.
          fillOpacity: modo === "calor" ? 0.06 : fondo === "satelite" ? (sel ? 0.35 : 0.18) : sel ? 0.55 : 0.38,
        },
      });
      capa.bindTooltip(`<b>${escapar(c.nombre)}</b><br>${c.personas.toLocaleString("es-CO")} personas`, {
        permanent: true,
        direction: "center",
        className: "etiqueta-comuna",
      });
      capa.on("click", (e) => {
        if (cb.current.ubicando) return; // el clic es para el punto
        L.DomEvent.stopPropagation(e);
        cb.current.alSeleccionar({ tipo: "comuna", nombre: c.nombre });
      });
      g.addLayer(capa);
    }
  }, [comunas, capas.comunas, seleccion, fondo, modo]);

  // Puestos: dónde VOTA la gente. Pin verde oscuro con una urna; borde punteado si no está confirmado.
  useEffect(() => {
    const g = capaPuestos.current;
    if (!g) return;
    g.clearLayers();
    if (!capas.puestos || modo === "calor") return;
    const max = Math.max(0, ...puestos.map((p) => p.personas));
    for (const p of puestos) {
      if (!ubicado(p) || (ubicando?.tipo === "puesto" && ubicando.clave === p.clave)) continue;
      const sel = seleccion?.tipo === "puesto" && seleccion.clave === p.clave;
      // Pin de mapa con una urna; más grande mientras más personas votan ahí. Los más grandes llevan la cifra.
      const t = radioPorCantidad(p.personas, max, 13, 22) * 2;
      const clases = ["pin-barrio pin-puesto", p.confirmada ? "" : "pin-sin-confirmar", sel ? "pin-elegido" : ""].join(" ");
      const cifra = p.personas >= max * 0.15 ? `<b class="pin-cifra">${p.personas}</b>` : "";
      const c = L.marker([p.lat!, p.lon!], {
        icon: L.divIcon({
          className: "",
          html: `<div class="${clases}" style="--t:${t}px"><span aria-hidden="true"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 21h18M5 21V10m5 0v11m4-11v11m5-11v11M2 9h20L12 3z"/></svg></span></div>${cifra}`,
          iconSize: [t, t],
          iconAnchor: [t / 2, Math.round(t * 1.21)],
          tooltipAnchor: [0, -Math.round(t * 1.05)],
        }),
        zIndexOffset: sel ? 1000 : p.personas,
        bubblingMouseEvents: false,
        title: `Puesto · ${p.nombre} · ${p.personas} personas`,
      });
      c.on("add", () => c.getElement()?.setAttribute("aria-label", c.options.title!));
      c.bindTooltip(`<b>${escapar(p.nombre)}</b><br>${p.personas} ${p.personas === 1 ? "persona" : "personas"}`, { direction: "top" });
      c.on("click", (e: L.LeafletMouseEvent) => {
        // Ubicando otro puesto: el clic encima de este también sirve para poner el punto.
        if (cb.current.ubicando) cb.current.alElegirPunto([e.latlng.lat, e.latlng.lng]);
        else cb.current.alSeleccionar({ tipo: "puesto", clave: p.clave });
      });
      g.addLayer(c);
    }
  }, [puestos, capas.puestos, modo, seleccion, ubicando?.tipo, ubicando?.clave]);

  // Barrios: dónde VIVE la gente. Pin verde hoja con una casa; borde punteado si la ubicación no está confirmada.
  useEffect(() => {
    const g = capaBarrios.current;
    if (!g) return;
    g.clearLayers();
    if (!capas.barrios || modo === "calor") return;
    const max = Math.max(0, ...barrios.map((b) => b.personas));
    for (const b of barrios) {
      if (!barrioUbicado(b) || (ubicando?.tipo === "barrio" && ubicando.clave === b.nombre)) continue;
      const sel = seleccion?.tipo === "barrio" && seleccion.nombre === b.nombre;
      // Pin de mapa con una casa; más grande mientras más personas viven ahí.
      const t = radioPorCantidad(b.personas, max, 13, 22) * 2;
      const clases = ["pin-barrio", b.confirmada ? "" : "pin-sin-confirmar", sel ? "pin-elegido" : ""].join(" ");
      const c = L.marker([b.lat!, b.lon!], {
        icon: L.divIcon({
          className: "",
          html: `<div class="${clases}" style="--t:${t}px"><span aria-hidden="true"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="white"><path d="M2 10 12 2l10 8v2h-2v9h-6v-7h-4v7H4v-9H2z"/></svg></span></div>`,
          iconSize: [t, t],
          iconAnchor: [t / 2, Math.round(t * 1.21)],
          tooltipAnchor: [0, -Math.round(t * 1.05)],
        }),
        zIndexOffset: sel ? 1000 : b.personas,
        bubblingMouseEvents: false,
        title: `Barrio · ${b.nombre} · ${b.personas} personas`,
      });
      c.on("add", () => c.getElement()?.setAttribute("aria-label", c.options.title!));
      c.bindTooltip(`<b>${escapar(b.nombre)}</b><br>${b.personas} ${b.personas === 1 ? "persona vive" : "personas viven"} aquí`, { direction: "top" });
      c.on("click", (e: L.LeafletMouseEvent) => {
        if (cb.current.ubicando) cb.current.alElegirPunto([e.latlng.lat, e.latlng.lng]);
        else cb.current.alSeleccionar({ tipo: "barrio", nombre: b.nombre });
      });
      g.addLayer(c);
    }
  }, [barrios, capas.barrios, modo, seleccion, ubicando?.tipo, ubicando?.clave]);

  // Capa de calor: encima de las comunas, debajo de los pines.
  useEffect(() => {
    const m = mapa.current;
    const c = capaCalor.current;
    if (!m || !c) return;
    if (modo === "calor") {
      c.definir(calor);
      if (!m.hasLayer(c)) c.addTo(m);
    } else if (m.hasLayer(c)) m.removeLayer(c);
  }, [modo, calor]);

  // Modo ubicar/mover: un punto que se puede arrastrar.
  useEffect(() => {
    const g = capaUbicar.current;
    const m = mapa.current;
    if (!g || !m) return;
    g.clearLayers();
    m.getContainer().style.cursor = ubicando ? "crosshair" : "";
    if (!ubicando?.punto) return;
    const marca = L.marker(ubicando.punto, {
      draggable: true,
      icon: L.divIcon({ className: "punto-ubicar", iconSize: [26, 26], iconAnchor: [13, 13] }),
    });
    marca.on("dragend", () => {
      const ll = marca.getLatLng();
      cb.current.alElegirPunto([ll.lat, ll.lng]);
    });
    g.addLayer(marca);
  }, [ubicando]);

  // Al elegir un líder, el mapa se acerca a donde está su gente; con «todos», vuelve a la ciudad.
  const primerEnfoque = useRef(true);
  useEffect(() => {
    const m = mapa.current;
    if (!m) return;
    if (primerEnfoque.current) {
      primerEnfoque.current = false;
      if (!enfoque.clave) return;
    }
    if (enfoque.puntos.length) m.flyToBounds(L.latLngBounds(enfoque.puntos), { paddingTopLeft: [25, 40], paddingBottomRight: [25, 15], maxZoom: 16, duration: 0.7, animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches });
    else m.flyTo(CENTRO, 13, { duration: 0.7, animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches });
    // Solo al cambiar de líder o usar el control de centrar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enfoque.clave, centrado]);

  // Al seleccionar desde la lista, el mapa se mueve hasta ahí.
  useEffect(() => {
    const m = mapa.current;
    if (!m || !seleccion) return;
    if (seleccion.tipo === "puesto") {
      const p = puestos.find((x) => x.clave === seleccion.clave);
      if (p && ubicado(p)) m.flyTo([p.lat!, p.lon!], Math.max(m.getZoom(), 15), { duration: 0.6, animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches });
    } else if (seleccion.tipo === "barrio") {
      const b = barrios.find((x) => x.nombre === seleccion.nombre);
      if (b && barrioUbicado(b)) m.flyTo([b.lat!, b.lon!], Math.max(m.getZoom(), 15), { duration: 0.6, animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches });
    } else {
      const c = comunas.find((x) => x.nombre === seleccion.nombre);
      if (c) m.flyToBounds(L.geoJSON(c.geometria).getBounds(), { padding: [30, 30], duration: 0.6, animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches });
    }
    // Solo cuando cambia la selección.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seleccion]);

  return (
    <>
      <div ref={caja} className="h-full w-full" role="application" aria-label="Mapa de Valledupar" />
      {falloFondo === fondo && !ubicando && (
        <div role="status" className="absolute top-3 right-3 left-14 z-[500] mx-auto flex max-w-fit flex-wrap items-center justify-center gap-2 rounded-ctl bg-white/95 px-3 py-2 text-[13px] shadow-md">
          El fondo del mapa no se pudo cargar.
          <button type="button" className="cursor-pointer font-semibold text-brand underline" onClick={() => {
            setFalloFondo(null);
            const capa = fondos.current?.[fondo];
            if (capa instanceof L.LayerGroup) capa.eachLayer((l) => { if (l instanceof L.TileLayer) l.redraw(); });
            else if (capa instanceof L.TileLayer) capa.redraw();
          }}>Reintentar</button>
        </div>
      )}
    </>
  );
}
