import { filtroPalabras } from "./filtros";

// Lógica del mapa (sin React ni Leaflet, para poder probarla).

export type PuestoBD = {
  nombre: string;
  lat: number | null;
  lon: number | null;
  direccion: string | null;
  comuna: string | null;
  fuente: "osm" | "manual" | null;
  confirmada: boolean;
  personas: number;
};

export type ComunaBD = {
  nombre: string;
  geometria: GeoJSON.Polygon | GeoJSON.MultiPolygon;
  fuente: "osm" | "calculada";
  nota: string | null;
};

/** Un puesto en el mapa. Agrupa los nombres escritos distinto solo por mayúsculas o
 *  tildes ("COL SANTO DOMINGO" / "Col Santo Domingo"): es el mismo lugar. */
export type PuestoMapa = {
  clave: string;
  nombre: string;
  nombres: string[];
  lat: number | null;
  lon: number | null;
  direccion: string | null;
  comuna: string | null;
  fuente: "osm" | "manual" | null;
  confirmada: boolean;
  personas: number;
};

export const RURAL = "Zona rural";

export function claveNombre(t: string) {
  return t
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function agruparPuestos(puestos: PuestoBD[]): PuestoMapa[] {
  const grupos = new Map<string, PuestoMapa>();
  const mayor = new Map<string, number>(); // personas del nombre que se muestra
  for (const p of puestos) {
    if (p.personas <= 0) continue;
    const k = claveNombre(p.nombre);
    const g = grupos.get(k);
    if (!g) {
      grupos.set(k, { clave: k, ...p, nombres: [p.nombre] });
      mayor.set(k, p.personas);
      continue;
    }
    g.nombres.push(p.nombre);
    // Se muestra el nombre que más personas usan.
    if (p.personas > (mayor.get(k) ?? 0)) {
      g.nombre = p.nombre;
      mayor.set(k, p.personas);
    }
    g.personas += p.personas;
    // Ubicación: la confirmada gana; si no, la primera que exista.
    if ((p.lat !== null && g.lat === null) || (p.confirmada && !g.confirmada && p.lat !== null)) {
      Object.assign(g, { lat: p.lat, lon: p.lon, direccion: p.direccion, comuna: p.comuna, fuente: p.fuente, confirmada: p.confirmada });
    }
  }
  return [...grupos.values()].sort((a, b) => b.personas - a.personas || a.nombre.localeCompare(b.nombre));
}

export const ubicado = (p: PuestoMapa) => p.lat !== null && p.lon !== null;

/** Personas por comuna, según dónde VOTAN (el puesto). Los puestos fuera de las
 *  comunas son zona rural; los que no están ubicados se cuentan aparte. */
export function personasPorComuna(puestos: PuestoMapa[], comunas: string[]) {
  const total = new Map<string, number>(comunas.map((c) => [c, 0]));
  let rural = 0;
  let sinUbicar = 0;
  for (const p of puestos) {
    if (!ubicado(p)) sinUbicar += p.personas;
    else if (p.comuna) total.set(p.comuna, (total.get(p.comuna) ?? 0) + p.personas);
    else rural += p.personas;
  }
  const lista = [...total.entries()].map(([nombre, personas]) => ({ nombre, personas }));
  if (rural) lista.push({ nombre: RURAL, personas: rural });
  lista.sort((a, b) => b.personas - a.personas || a.nombre.localeCompare(b.nombre, "es", { numeric: true }));
  return { lista, sinUbicar };
}

// Escala de verdes de la marca: de casi blanco a verde oscuro.
export const ESCALA = ["#eef6ea", "#cde8c2", "#9fd18a", "#62b04c", "#2f7a26", "#214820"] as const;

/** Color según la parte del máximo (0 → el más claro). */
export function colorPorCantidad(n: number, max: number) {
  if (n <= 0 || max <= 0) return ESCALA[0];
  const i = Math.min(ESCALA.length - 1, 1 + Math.floor((n / max) * (ESCALA.length - 1) - 1e-9));
  return ESCALA[Math.max(1, i)];
}

/** Radio del círculo de un puesto: crece con la raíz (el área es proporcional a las personas). */
export function radioPorCantidad(n: number, max: number, min = 7, tope = 28) {
  if (max <= 0) return min;
  return Math.round(min + (tope - min) * Math.sqrt(Math.max(0, n) / max));
}

/** Punto dentro de un polígono GeoJSON (rayos; suficiente para comunas). */
export function puntoEnComuna(lon: number, lat: number, g: GeoJSON.Polygon | GeoJSON.MultiPolygon) {
  const poligonos = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
  return poligonos.some((anillos) => {
    let dentro = false;
    anillos.forEach((anillo, i) => {
      let cruza = false;
      for (let a = 0, b = anillo.length - 1; a < anillo.length; b = a++) {
        const [xa, ya] = anillo[a]!;
        const [xb, yb] = anillo[b]!;
        if (ya > lat !== yb > lat && lon < ((xb - xa) * (lat - ya)) / (yb - ya) + xa) cruza = !cruza;
      }
      // El primer anillo es el borde; los demás, huecos.
      if (cruza) dentro = i === 0 ? true : false;
    });
    return dentro;
  });
}

export function comunaDe(lon: number, lat: number, comunas: Pick<ComunaBD, "nombre" | "geometria">[]) {
  return comunas.find((c) => puntoEnComuna(lon, lat, c.geometria))?.nombre ?? null;
}

// ---------------------------------------------------------------------------
// Barrios (parte 2)
// ---------------------------------------------------------------------------
export type BarrioBD = {
  nombre: string;
  /** Todas las formas en que aparece escrito (incluye el nombre principal). */
  nombres: string[];
  lat: number | null;
  lon: number | null;
  comuna: string | null;
  fuente: "asistente" | "manual" | null;
  confirmada: boolean;
  nota: string | null;
  personas: number;
};

export const barrioUbicado = (b: BarrioBD) => b.lat !== null && b.lon !== null;

/** Personas por comuna según dónde VIVEN (el barrio ubicado). */
export function vivenPorComuna(barrios: BarrioBD[], comunas: string[]) {
  const total = new Map<string, number>(comunas.map((c) => [c, 0]));
  let rural = 0;
  let sinUbicar = 0;
  for (const b of barrios) {
    if (b.personas <= 0) continue;
    // La comuna cuenta aunque el barrio aún no tenga punto en el mapa.
    if (b.comuna) total.set(b.comuna, (total.get(b.comuna) ?? 0) + b.personas);
    else if (barrioUbicado(b)) rural += b.personas;
    else sinUbicar += b.personas;
  }
  const lista = [...total.entries()].map(([nombre, personas]) => ({ nombre, personas }));
  if (rural) lista.push({ nombre: RURAL, personas: rural });
  lista.sort((a, b) => b.personas - a.personas || a.nombre.localeCompare(b.nombre, "es", { numeric: true }));
  return { lista, sinUbicar };
}

// ---------------------------------------------------------------------------
// Filtro por líder (parte 3)
// ---------------------------------------------------------------------------
/** Personas de un referente por barrio y puesto (vínculos activos), tal como vienen escritos. */
export type PorReferente = { referente_id: string; barrio: string | null; puesto: string | null; personas: number };

export type ReferenteMapa = { id: string; nombre: string; tipo: string; personas: number };

/** Barrios y puestos con solo las personas de un referente (los que quedan en cero se quitan). */
export function filtrarPorReferente(barrios: BarrioBD[], puestos: PuestoBD[], filas: PorReferente[], referenteId: string) {
  const porBarrio = new Map<string, number>();
  const porPuesto = new Map<string, number>();
  for (const f of filas) {
    if (f.referente_id !== referenteId) continue;
    if (f.barrio) porBarrio.set(f.barrio, (porBarrio.get(f.barrio) ?? 0) + f.personas);
    if (f.puesto) porPuesto.set(f.puesto, (porPuesto.get(f.puesto) ?? 0) + f.personas);
  }
  return {
    barrios: barrios
      .map((b) => ({ ...b, personas: b.nombres.reduce((s, n) => s + (porBarrio.get(n) ?? 0), 0) }))
      .filter((b) => b.personas > 0)
      .sort((a, b) => b.personas - a.personas || a.nombre.localeCompare(b.nombre)),
    puestos: puestos.map((p) => ({ ...p, personas: porPuesto.get(p.nombre) ?? 0 })),
  };
}
/** La búsqueda no modifica los datos que alimentan las capas y sus totales. */
export function buscarLugares(barrios: BarrioBD[], puestos: PuestoMapa[], texto: string) {
  const coincide = filtroPalabras(texto);
  return {
    barrios: barrios.filter((b) => coincide(b.nombre, ...b.nombres, b.comuna)),
    puestos: puestos.filter((p) => coincide(p.nombre, ...p.nombres, p.comuna, p.direccion)),
  };
}
