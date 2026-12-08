import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { MODELO } from "@/lib/asistente/config";

// Agente que propone dónde queda un barrio de Valledupar.
// - Busca en internet (máximo 2 búsquedas) y en OpenStreetMap (Nominatim).
// - No inventa coordenadas: deben salir de OpenStreetMap o de la estimación por puestos.
// - Solo recibe nombres de lugares públicos (barrio, puestos de votación): nunca datos de personas.
// - Devuelve una PROPUESTA: la administradora la confirma o la mueve en el mapa.

export type PistaPuesto = { nombre: string; lat: number; lon: number; personas: number };

export const COMUNAS_VALIDAS = ["Comuna 1", "Comuna 2", "Comuna 3", "Comuna 4", "Comuna 5", "Comuna 6", "rural", "desconocida"] as const;
type ComunaFuente = (typeof COMUNAS_VALIDAS)[number];

export type Propuesta =
  | { ok: true; lat: number; lon: number; confianza: "alta" | "media" | "baja"; comuna: ComunaFuente; explicacion: string; fuentes: string[] }
  | { ok: false; comuna: ComunaFuente; explicacion: string; fuentes: string[] };

export type Gasto = { entrada: number; salida: number; busquedas: number; usd: number };

const MAX_BUSQUEDAS = 2;
const MAX_VUELTAS = 6;
// Precios de Claude Haiku 5.5 y de la búsqueda web (US$).
const USD_ENTRADA = 0.1 / 1e6;
const USD_SALIDA = 0.5 / 1e6;
const USD_BUSQUEDA = 0.01;
// Caja del municipio (incluye corregimientos): oeste, norte, este, sur.
const CAJA = "-73.90,10.95,-72.80,9.80";
export const dentroDelMunicipio = (lat: number, lon: number) => lat > 9.8 && lat < 10.95 && lon > -73.9 && lon < -72.8;

const SISTEMA = `Ubicas barrios de Valledupar (Cesar, Colombia) en el mapa para una campaña política.
Te dan el nombre de UN barrio (con las otras formas en que aparece escrito) y los puestos de votación donde vota su gente,
con sus coordenadas; la gente suele votar cerca de donde vive, así que son una pista, no la respuesta.

Cómo trabajar:
1. Busca en internet (máximo ${MAX_BUSQUEDAS} búsquedas, siempre con "Valledupar" en el texto) dónde queda el barrio: comuna, calles, avenidas o lugares conocidos cercanos.
2. Usa buscar_en_mapa para obtener coordenadas de OpenStreetMap: del barrio, de una calle o avenida del barrio,
   de un cruce ("Calle 44 con Carrera 19") o de un lugar cercano (colegio, parque, iglesia).
3. Termina SIEMPRE llamando a proponer_ubicacion (o a no_encontrado si no tienes coordenadas confiables).

La COMUNA importa aunque no haya coordenadas: dila en ambas herramientas según lo que digan las fuentes
(Comuna 1 a 6; "rural" si es corregimiento o vereda; "desconocida" si ninguna fuente lo dice).

Reglas:
- NUNCA inventes coordenadas: usa las que devolvió buscar_en_mapa, o las de la estimación por puestos (y entonces la confianza es "baja").
- confianza "alta": el barrio mismo o una calle suya está en OpenStreetMap; "media": un lugar o cruce que una fuente sitúa en el barrio; "baja": solo la estimación.
- Si el nombre es ambiguo o es un conjunto o urbanización pequeña sin rastro, usa "baja" o no_encontrado.
- explicacion: una o dos frases en español sencillo (qué encontraste y de dónde salió el punto). fuentes: las páginas usadas (URL) y "OpenStreetMap".
- No escribas texto fuera de las herramientas.`;

const HERRAMIENTAS: Anthropic.ToolUnion[] = [
  // Sin user_location: la API no acepta el país CO. La ciudad va en el texto de cada búsqueda.
  { type: "web_search_20250305", name: "web_search", max_uses: MAX_BUSQUEDAS },
  {
    name: "buscar_en_mapa",
    description:
      "Busca en OpenStreetMap un lugar de Valledupar (barrio, calle, cruce de calles, colegio, parque) y devuelve hasta 5 resultados con su tipo y coordenadas. Escribe solo el lugar, sin 'Valledupar'.",
    input_schema: {
      type: "object",
      properties: { lugar: { type: "string", description: "Por ejemplo: «Barrio Panamá», «Calle 44 con Carrera 19», «Parque de Las Madres»" } },
      required: ["lugar"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "proponer_ubicacion",
    description: "Entrega la ubicación propuesta del barrio. Las coordenadas deben venir de buscar_en_mapa o de la estimación por puestos.",
    input_schema: {
      type: "object",
      properties: {
        lat: { type: "number" },
        lon: { type: "number" },
        confianza: { type: "string", enum: ["alta", "media", "baja"] },
        comuna: { type: "string", enum: [...COMUNAS_VALIDAS], description: "Comuna según las fuentes (no según el punto)." },
        explicacion: { type: "string" },
        fuentes: { type: "array", items: { type: "string" } },
      },
      required: ["lat", "lon", "confianza", "comuna", "explicacion", "fuentes"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "no_encontrado",
    description: "Úsala si no hay coordenadas confiables. Igual di la comuna si alguna fuente la menciona.",
    input_schema: {
      type: "object",
      properties: {
        comuna: { type: "string", enum: [...COMUNAS_VALIDAS] },
        explicacion: { type: "string" },
        fuentes: { type: "array", items: { type: "string" } },
      },
      required: ["comuna", "explicacion", "fuentes"],
      additionalProperties: false,
    },
    strict: true,
  },
];

// Nominatim pide máximo una consulta por segundo e identificarse.
let ultimaConsulta = 0;
async function buscarEnMapa(lugar: string) {
  const espera = ultimaConsulta + 1100 - Date.now();
  if (espera > 0) await new Promise((r) => setTimeout(r, espera));
  ultimaConsulta = Date.now();
  const url =
    "https://nominatim.openstreetmap.org/search?" +
    new URLSearchParams({ q: `${lugar.slice(0, 150)}, Valledupar, Cesar, Colombia`, format: "jsonv2", limit: "5", viewbox: CAJA, bounded: "1" });
  try {
    const r = await fetch(url, { headers: { "User-Agent": "sistema-campana-mapa/0.1" }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return { error: `OpenStreetMap respondió ${r.status}` };
    const datos = (await r.json()) as { name?: string; display_name: string; category: string; type: string; lat: string; lon: string }[];
    return {
      resultados: datos.map((d) => ({
        nombre: d.name || d.display_name.split(",")[0],
        detalle: d.display_name.split(",").slice(0, 4).join(","),
        tipo: `${d.category}/${d.type}`,
        lat: Number(d.lat),
        lon: Number(d.lon),
      })),
    };
  } catch {
    return { error: "OpenStreetMap no respondió" };
  }
}

/** Centro de los puestos donde vota la gente del barrio, pesado por personas. */
export function estimacionPorPuestos(pistas: PistaPuesto[]) {
  const total = pistas.reduce((s, p) => s + p.personas, 0);
  if (!total) return null;
  return {
    lat: pistas.reduce((s, p) => s + p.lat * p.personas, 0) / total,
    lon: pistas.reduce((s, p) => s + p.lon * p.personas, 0) / total,
  };
}

export async function ubicarBarrio(
  nombre: string,
  variantes: string[],
  pistas: PistaPuesto[],
): Promise<{ propuesta: Propuesta; gasto: Gasto }> {
  const cliente = new Anthropic();
  const estimacion = estimacionPorPuestos(pistas);
  const contexto = [
    `Barrio: «${nombre}»`,
    variantes.length ? `También aparece escrito: ${variantes.map((v) => `«${v}»`).join(", ")}` : "",
    pistas.length
      ? "Puestos de votación de su gente:\n" + pistas.map((p) => `- ${p.nombre}: ${p.personas} personas (lat ${p.lat.toFixed(5)}, lon ${p.lon.toFixed(5)})`).join("\n")
      : "No hay puestos ubicados de su gente.",
    estimacion ? `Estimación por puestos: lat ${estimacion.lat.toFixed(5)}, lon ${estimacion.lon.toFixed(5)}` : "Sin estimación por puestos.",
  ]
    .filter(Boolean)
    .join("\n");

  const mensajes: Anthropic.MessageParam[] = [{ role: "user", content: contexto }];
  const gasto: Gasto = { entrada: 0, salida: 0, busquedas: 0, usd: 0 };
  const sumar = (m: Anthropic.Message) => {
    gasto.entrada += m.usage.input_tokens + (m.usage.cache_read_input_tokens ?? 0) + (m.usage.cache_creation_input_tokens ?? 0);
    gasto.salida += m.usage.output_tokens;
    gasto.busquedas += m.usage.server_tool_use?.web_search_requests ?? 0;
    gasto.usd = gasto.entrada * USD_ENTRADA + gasto.salida * USD_SALIDA + gasto.busquedas * USD_BUSQUEDA;
  };

  for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta++) {
    const msj = await cliente.messages
      .stream({
        model: MODELO,
        max_tokens: 4000,
        output_config: { effort: "low" },
        system: SISTEMA,
        tools: HERRAMIENTAS,
        messages: mensajes,
      })
      .finalMessage();
    sumar(msj);
    if (msj.stop_reason === "refusal") return { propuesta: { ok: false, comuna: "desconocida", explicacion: "El asistente no pudo procesar este barrio.", fuentes: [] }, gasto };
    // pause_turn: la búsqueda web sigue en el servidor; se reenvía el turno tal cual.
    if (msj.stop_reason === "pause_turn") {
      mensajes.push({ role: "assistant", content: msj.content });
      continue;
    }
    const usos = msj.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    const final = usos.find((u) => u.name === "proponer_ubicacion" || u.name === "no_encontrado");
    if (final) {
      const e = final.input as { lat?: number; lon?: number; confianza?: "alta" | "media" | "baja"; comuna?: string; explicacion?: string; fuentes?: string[] };
      const comuna: ComunaFuente = (COMUNAS_VALIDAS as readonly string[]).includes(String(e.comuna)) ? (e.comuna as ComunaFuente) : "desconocida";
      const explicacion = String(e.explicacion ?? "").slice(0, 600);
      const fuentes = (Array.isArray(e.fuentes) ? e.fuentes : []).map(String).slice(0, 6);
      if (final.name === "no_encontrado") return { propuesta: { ok: false, comuna, explicacion: explicacion || "Sin coordenadas confiables.", fuentes }, gasto };
      const lat = Number(e.lat);
      const lon = Number(e.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || !dentroDelMunicipio(lat, lon)) {
        return { propuesta: { ok: false, comuna, explicacion: "El punto propuesto quedó fuera de Valledupar; se descartó. " + explicacion, fuentes }, gasto };
      }
      return { propuesta: { ok: true, lat, lon, confianza: e.confianza ?? "baja", comuna, explicacion, fuentes }, gasto };
    }
    if (msj.stop_reason !== "tool_use" || usos.length === 0) break;
    mensajes.push({ role: "assistant", content: msj.content });
    const resultados: Anthropic.ToolResultBlockParam[] = [];
    for (const u of usos) {
      if (u.name === "buscar_en_mapa") {
        const lugar = String((u.input as { lugar?: unknown }).lugar ?? "");
        resultados.push({ type: "tool_result", tool_use_id: u.id, content: JSON.stringify(await buscarEnMapa(lugar)) });
      } else {
        resultados.push({ type: "tool_result", tool_use_id: u.id, content: "Herramienta desconocida.", is_error: true });
      }
    }
    mensajes.push({ role: "user", content: resultados });
  }
  return { propuesta: { ok: false, comuna: "desconocida", explicacion: "El asistente no llegó a una propuesta.", fuentes: [] }, gasto };
}
