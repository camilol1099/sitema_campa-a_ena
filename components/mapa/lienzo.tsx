"use client";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import { colorPorCantidad, radioPorCantidad, ubicado, type ComunaBD, type PuestoMapa } from "@/lib/mapa";

// Mapa de OpenStreetMap con Leaflet. Solo dibuja: el estado vive en MapaCampana.

export type Seleccion = { tipo: "puesto"; clave: string } | { tipo: "comuna"; nombre: string } | null;

type Props = {
  comunas: (ComunaBD & { personas: number })[];
  puestos: PuestoMapa[];
  capas: { comunas: boolean; puestos: boolean };
  seleccion: Seleccion;
  /** Modo de ubicar o mover un puesto: muestra un punto que se puede arrastrar. */
  ubicando: { clave: string; punto: [number, number] | null } | null;
  alSeleccionar: (s: Seleccion) => void;
  alElegirPunto: (p: [number, number]) => void;
};

const CENTRO: L.LatLngExpression = [10.468, -73.255];
const VERDE = "#214820";

const escapar = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export default function Lienzo({ comunas, puestos, capas, seleccion, ubicando, alSeleccionar, alElegirPunto }: Props) {
  const caja = useRef<HTMLDivElement>(null);
  const mapa = useRef<L.Map | null>(null);
  const capaComunas = useRef<L.LayerGroup | null>(null);
  const capaPuestos = useRef<L.LayerGroup | null>(null);
  const capaUbicar = useRef<L.LayerGroup | null>(null);
  // Funciones más recientes, para los eventos de Leaflet (que se registran una vez).
  const cb = useRef({ alSeleccionar, alElegirPunto, ubicando });
  useEffect(() => {
    cb.current = { alSeleccionar, alElegirPunto, ubicando };
  });

  // Crear el mapa una sola vez.
  useEffect(() => {
    if (!caja.current || mapa.current) return;
    const m = L.map(caja.current, { zoomControl: true, attributionControl: true, minZoom: 9, maxZoom: 19 }).setView(CENTRO, 13);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(m);
    capaComunas.current = L.layerGroup().addTo(m);
    capaPuestos.current = L.layerGroup().addTo(m);
    capaUbicar.current = L.layerGroup().addTo(m);
    m.on("click", (e: L.LeafletMouseEvent) => {
      if (cb.current.ubicando) cb.current.alElegirPunto([e.latlng.lat, e.latlng.lng]);
    });
    mapa.current = m;
    return () => {
      m.remove();
      mapa.current = null;
    };
  }, []);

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
          fillOpacity: sel ? 0.55 : 0.38,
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
  }, [comunas, capas.comunas, seleccion]);

  // Puestos: círculo más grande cuantas más personas; borde punteado si no está confirmado.
  useEffect(() => {
    const g = capaPuestos.current;
    if (!g) return;
    g.clearLayers();
    if (!capas.puestos) return;
    const max = Math.max(0, ...puestos.map((p) => p.personas));
    for (const p of puestos) {
      if (!ubicado(p) || ubicando?.clave === p.clave) continue;
      const sel = seleccion?.tipo === "puesto" && seleccion.clave === p.clave;
      const c = L.circleMarker([p.lat!, p.lon!], {
        radius: radioPorCantidad(p.personas, max),
        color: sel ? "#e8431e" : "#ffffff",
        weight: sel ? 4 : 2,
        dashArray: p.confirmada ? undefined : "3 3",
        fillColor: VERDE,
        fillOpacity: 0.85,
        bubblingMouseEvents: false,
      });
      c.bindTooltip(`<b>${escapar(p.nombre)}</b><br>${p.personas} ${p.personas === 1 ? "persona" : "personas"}`, { direction: "top" });
      c.on("click", (e: L.LeafletMouseEvent) => {
        // Ubicando otro puesto: el clic encima de este también sirve para poner el punto.
        if (cb.current.ubicando) cb.current.alElegirPunto([e.latlng.lat, e.latlng.lng]);
        else cb.current.alSeleccionar({ tipo: "puesto", clave: p.clave });
      });
      g.addLayer(c);
      if (p.personas >= max * 0.15) {
        L.marker([p.lat!, p.lon!], {
          icon: L.divIcon({ className: "cifra-puesto", html: String(p.personas), iconSize: [30, 16] }),
          interactive: false,
        }).addTo(g);
      }
    }
  }, [puestos, capas.puestos, seleccion, ubicando?.clave]);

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

  // Al seleccionar desde la lista, el mapa se mueve hasta ahí.
  useEffect(() => {
    const m = mapa.current;
    if (!m || !seleccion) return;
    if (seleccion.tipo === "puesto") {
      const p = puestos.find((x) => x.clave === seleccion.clave);
      if (p && ubicado(p)) m.flyTo([p.lat!, p.lon!], Math.max(m.getZoom(), 15), { duration: 0.6 });
    } else {
      const c = comunas.find((x) => x.nombre === seleccion.nombre);
      if (c) m.flyToBounds(L.geoJSON(c.geometria).getBounds(), { padding: [30, 30], duration: 0.6 });
    }
    // Solo cuando cambia la selección.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seleccion]);

  return <div ref={caja} className="h-full w-full" role="application" aria-label="Mapa de Valledupar" />;
}
