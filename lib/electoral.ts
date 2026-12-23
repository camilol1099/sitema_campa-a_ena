// Análisis electoral: resultados oficiales del Concejo por puesto, comparados con la gente registrada.
// Aquí solo hay cifras por puesto; nunca datos de personas.

export const LISTA = "UNIDOS POR VALLEDUPAR";
export const CANDIDATO = "JESUS ALBERTO PERPIÑAN CARDENAS";
export const FUERA_DE_COMUNA = "Corregimientos y otros";

// El Concejo tiene 19 curules: 18 se reparten por votos y 1 es para el segundo candidato a la Alcaldía
// (Estatuto de la Oposición, Ley 1909 de 2018).
export const CURULES_POR_VOTOS = 18;

const NO_VALIDOS = ["VOTOS NULOS", "VOTOS NO MARCADOS"];
const BLANCO = "VOTOS EN BLANCO";

export type PuestoAnalisis = {
  codigo: string;
  nombre: string;
  comuna: string | null;
  mesas: number;
  validos: number;
  lista: number;
  candidato: number;
  personas: number;
  /** Hay gente registrada con este nombre de puesto, pero no se sabe en cuál de las sedes: su cifra no es confiable. */
  dudoso?: boolean;
};
export type VotosLista = { anio: number; lista: string; votos: number };
export type VotosCandidato = { candidato: string; votos: number };
export type PuestoSinCodigo = { nombre: string; personas: number };

/** Reparto por cifra repartidora: solo entran las listas que llegan al umbral (la mitad del cociente electoral). */
export function repartirCurules(listas: { lista: string; votos: number }[], curules = CURULES_POR_VOTOS) {
  const validos = listas.filter((l) => !NO_VALIDOS.includes(l.lista)).reduce((s, l) => s + l.votos, 0);
  const umbral = validos / curules / 2;
  const partidos = listas.filter((l) => !NO_VALIDOS.includes(l.lista) && l.lista !== BLANCO);
  const cocientes = partidos
    .filter((l) => l.votos > 0 && l.votos >= umbral)
    .flatMap((l) => Array.from({ length: curules }, (_, i) => ({ lista: l.lista, valor: l.votos / (i + 1) })))
    .sort((a, b) => b.valor - a.valor)
    .slice(0, curules);
  const cifra = cocientes.at(-1)?.valor ?? 0;
  const filas = partidos
    .map((l) => ({ ...l, curules: cocientes.filter((c) => c.lista === l.lista).length }))
    .sort((a, b) => b.votos - a.votos);
  return { validos, umbral, cifra, filas };
}

/** Votos que le faltaron a una lista para una curul más, si las demás listas sacaban lo mismo. */
export function faltanParaOtraCurul(listas: { lista: string; votos: number }[], lista: string, curules = CURULES_POR_VOTOS) {
  const actual = repartirCurules(listas, curules).filas.find((f) => f.lista === lista);
  if (!actual) return null;
  const alcanza = (mas: number) =>
    repartirCurules(listas.map((l) => (l.lista === lista ? { ...l, votos: l.votos + mas } : l)), curules)
      .filas.find((f) => f.lista === lista)!.curules > actual.curules;
  let bajo = 0;
  let alto = 1;
  while (!alcanza(alto)) {
    alto *= 2;
    if (alto > 10_000_000) return null;
  }
  while (alto - bajo > 1) {
    const medio = Math.floor((alto + bajo) / 2);
    if (alcanza(medio)) alto = medio;
    else bajo = medio;
  }
  return alto;
}

/** Puesto del candidato dentro de su lista y votos que le faltaron para ser el primero. */
export function posicionEnLista(candidatos: VotosCandidato[], candidato: string) {
  const orden = [...candidatos].sort((a, b) => b.votos - a.votos);
  const i = orden.findIndex((c) => c.candidato === candidato);
  if (i < 0) return null;
  return { posicion: i + 1, votos: orden[i]!.votos, detrasDelPrimero: orden[0]!.votos - orden[i]!.votos };
}

const claveSede = (t: string) => t.normalize("NFD").replace(/[^A-Za-z0-9]/g, "").toUpperCase();

/** Marca los puestos cuyo nombre coincide con uno del sistema que quedó sin asignar (p. ej. dos sedes con el mismo nombre). */
export function marcarDudosos(puestos: PuestoAnalisis[], sinPuesto: PuestoSinCodigo[]): PuestoAnalisis[] {
  const claves = new Set(sinPuesto.map((p) => claveSede(p.nombre)));
  return puestos.map((p) => (claves.has(claveSede(p.nombre)) ? { ...p, dudoso: true } : p));
}

export function porComuna(puestos: PuestoAnalisis[]) {
  const grupos = new Map<string, { comuna: string; validos: number; lista: number; candidato: number; personas: number }>();
  for (const p of puestos) {
    const comuna = p.comuna ?? FUERA_DE_COMUNA;
    const g = grupos.get(comuna) ?? { comuna, validos: 0, lista: 0, candidato: 0, personas: 0 };
    g.validos += p.validos;
    g.lista += p.lista;
    g.candidato += p.candidato;
    g.personas += p.personas;
    grupos.set(comuna, g);
  }
  return [...grupos.values()].sort((a, b) => a.comuna.localeCompare(b.comuna, "es", { numeric: true }))
    .sort((a, b) => Number(a.comuna === FUERA_DE_COMUNA) - Number(b.comuna === FUERA_DE_COMUNA));
}

// ---------------------------------------------------------------------------
// Etapa 2: metas por puesto y avance por referente (líder, empresario o aliado)
// ---------------------------------------------------------------------------
export type Metas = Record<string, number>;
export type PersonasDeReferente = { referente_id: string; codigo: string | null; personas: number };
export type ReferenteAnalisis = { id: string; nombre: string };

export const META_MAXIMA = 100_000;

/** Lee la meta escrita: «1.200» o «1200». Vacío = quitar la meta. */
export function leerMeta(texto: string): { ok: true; meta: number | null } | { ok: false; error: string } {
  const t = texto.trim();
  if (!t) return { ok: true, meta: null };
  if (!/^(\d+|\d{1,3}(\.\d{3})+)$/.test(t)) return { ok: false, error: "Escriba solo un número entero." };
  const meta = Number(t.replaceAll(".", ""));
  if (meta < 1 || meta > META_MAXIMA) return { ok: false, error: "La meta debe estar entre 1 y 100.000." };
  return { ok: true, meta };
}

/** Avance de un puesto frente a su meta; sin meta (o con cifra dudosa) no hay avance. */
export function avanceDePuesto(p: PuestoAnalisis, metas: Metas) {
  const meta = metas[p.codigo];
  if (!meta || p.dudoso) return null;
  return { meta, faltan: Math.max(0, meta - p.personas), pct: Math.round((100 * p.personas) / meta) };
}

/** Suma de los puestos que tienen meta (los dudosos no entran: no se conoce su avance). */
export function resumenMetas(puestos: PuestoAnalisis[], metas: Metas) {
  const con = puestos.filter((p) => avanceDePuesto(p, metas));
  return {
    puestos: con.length,
    meta: con.reduce((s, p) => s + metas[p.codigo]!, 0),
    personas: con.reduce((s, p) => s + p.personas, 0),
    cumplidos: con.filter((p) => p.personas >= metas[p.codigo]!).length,
  };
}

/** Quién trae gente a un puesto, de más a menos. */
export function referentesDePuesto(codigo: string, filas: PersonasDeReferente[], referentes: ReferenteAnalisis[]) {
  const nombre = new Map(referentes.map((r) => [r.id, r.nombre]));
  return filas
    .filter((f) => f.codigo === codigo)
    .map((f) => ({ id: f.referente_id, nombre: nombre.get(f.referente_id) ?? "Sin nombre", personas: f.personas }))
    .sort((a, b) => b.personas - a.personas || a.nombre.localeCompare(b.nombre, "es"));
}

/** Los puestos donde votan las personas de un referente, y cuántas no tienen puesto conocido. */
export function puestosDeReferente(id: string, filas: PersonasDeReferente[], puestos: PuestoAnalisis[]) {
  const propias = filas.filter((f) => f.referente_id === id);
  const porCodigo = new Map(puestos.map((p) => [p.codigo, p]));
  const lista = propias
    .flatMap((f) => {
      const puesto = f.codigo ? porCodigo.get(f.codigo) : undefined;
      return puesto ? [{ puesto, personas: f.personas }] : [];
    })
    .sort((a, b) => b.personas - a.personas || a.puesto.nombre.localeCompare(b.puesto.nombre, "es"));
  const total = propias.reduce((s, f) => s + f.personas, 0);
  return { total, lista, sinPuesto: total - lista.reduce((s, x) => s + x.personas, 0) };
}
