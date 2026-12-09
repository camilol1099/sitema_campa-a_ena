"use server";

import { refresh } from "next/cache";
import { comunaDe, type ComunaBD } from "@/lib/mapa";
import { rutaPersona } from "@/lib/rutas";
import { crearClienteServidor } from "@/lib/supabase/server";
import type { TipoReferente } from "@/lib/ejes";
import { dentroDelMunicipio, ubicarBarrio, type Gasto } from "@/lib/ubicar-barrio";

// Acciones del mapa. Todo pasa por la sesión de la administradora (RLS).

export type PersonaDePuesto = {
  id: string;
  nombre: string;
  mesa: number | null;
  barrio: string | null;
  lider: string | null;
  /** Referentes con vínculo activo (para el filtro por líder del mapa). */
  referentes: string[];
  href: string;
};

// Un puesto puede tener varios nombres (mismo lugar escrito distinto): máximo 5.
function nombresValidos(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > 5) return null;
  return v.every((n) => typeof n === "string" && n.length >= 2 && n.length <= 120) ? (v as string[]) : null;
}

export async function personasDePuesto(nombres: string[]): Promise<PersonaDePuesto[] | null> {
  const lista = nombresValidos(nombres);
  if (!lista) return null;
  const supabase = await crearClienteServidor();
  const { data, error } = await supabase
    .from("personas")
    .select("id,nombre,mesa,barrio,vinculos(activo,referente:referentes(id,tipo,nombre))")
    .in("puesto_votacion", lista)
    .order("nombre")
    .limit(1000);
  if (error) return null;
  type Fila = {
    id: string;
    nombre: string;
    mesa: number | null;
    barrio: string | null;
    vinculos: { activo: boolean; referente: { id: string; tipo: TipoReferente; nombre: string } | null }[];
  };
  return (data as unknown as Fila[]).map((p) => {
    const r = p.vinculos.find((v) => v.activo && v.referente)?.referente ?? null;
    const activos = p.vinculos.filter((v) => v.activo && v.referente).map((v) => v.referente!.id);
    return { id: p.id, nombre: p.nombre, mesa: p.mesa, barrio: p.barrio, lider: r?.nombre ?? null, referentes: activos, href: rutaPersona(p.id, r) };
  });
}


export async function guardarUbicacionPuesto(
  nombres: string[],
  lat: number,
  lon: number,
): Promise<{ ok: boolean; mensaje?: string; comuna?: string | null }> {
  const lista = nombresValidos(nombres);
  if (!lista || !Number.isFinite(lat) || !Number.isFinite(lon)) return { ok: false, mensaje: "Datos no válidos." };
  if (!dentroDelMunicipio(lat, lon)) return { ok: false, mensaje: "Ese punto está fuera de Valledupar." };
  const supabase = await crearClienteServidor();
  const { data: comunas } = await supabase.from("comunas").select("nombre,geometria");
  const comuna = comunaDe(lon, lat, (comunas ?? []) as Pick<ComunaBD, "nombre" | "geometria">[]);
  const { error } = await supabase
    .from("puestos_votacion")
    .update({
      lat,
      lon,
      comuna,
      ubicacion_fuente: "manual",
      ubicacion_confirmada: true,
      ubicado_at: new Date().toISOString(),
    })
    .in("nombre", lista);
  if (error) return { ok: false, mensaje: "No se pudo guardar. Intente de nuevo." };
  refresh();
  return { ok: true, comuna };
}

export async function confirmarUbicacionPuesto(nombres: string[]): Promise<{ ok: boolean; mensaje?: string }> {
  const lista = nombresValidos(nombres);
  if (!lista) return { ok: false, mensaje: "Datos no válidos." };
  const supabase = await crearClienteServidor();
  const { error } = await supabase
    .from("puestos_votacion")
    .update({ ubicacion_confirmada: true })
    .in("nombre", lista)
    .not("lat", "is", null);
  if (error) return { ok: false, mensaje: "No se pudo guardar. Intente de nuevo." };
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Barrios
// ---------------------------------------------------------------------------
const nombreValido = (n: unknown): n is string => typeof n === "string" && n.length >= 2 && n.length <= 80;

/** Personas que viven en un barrio (con todas sus formas de escribirlo). */
export async function personasDeBarrio(nombres: string[]): Promise<PersonaDePuesto[] | null> {
  if (!Array.isArray(nombres) || nombres.length === 0 || nombres.length > 30 || !nombres.every(nombreValido)) return null;
  const supabase = await crearClienteServidor();
  const { data, error } = await supabase
    .from("personas")
    .select("id,nombre,mesa,barrio,vinculos(activo,referente:referentes(id,tipo,nombre))")
    .in("barrio", nombres)
    .order("nombre")
    .limit(1000);
  if (error) return null;
  type Fila = {
    id: string;
    nombre: string;
    mesa: number | null;
    barrio: string | null;
    vinculos: { activo: boolean; referente: { id: string; tipo: TipoReferente; nombre: string } | null }[];
  };
  return (data as unknown as Fila[]).map((p) => {
    const r = p.vinculos.find((v) => v.activo && v.referente)?.referente ?? null;
    const activos = p.vinculos.filter((v) => v.activo && v.referente).map((v) => v.referente!.id);
    return { id: p.id, nombre: p.nombre, mesa: p.mesa, barrio: p.barrio, lider: r?.nombre ?? null, referentes: activos, href: rutaPersona(p.id, r) };
  });
}

async function comunaDelPunto(supabase: Awaited<ReturnType<typeof crearClienteServidor>>, lat: number, lon: number) {
  const { data: comunas } = await supabase.from("comunas").select("nombre,geometria");
  return comunaDe(lon, lat, (comunas ?? []) as Pick<ComunaBD, "nombre" | "geometria">[]);
}

export async function guardarUbicacionBarrio(
  nombre: string,
  lat: number,
  lon: number,
): Promise<{ ok: boolean; mensaje?: string; comuna?: string | null }> {
  if (!nombreValido(nombre) || !Number.isFinite(lat) || !Number.isFinite(lon)) return { ok: false, mensaje: "Datos no válidos." };
  if (!dentroDelMunicipio(lat, lon)) return { ok: false, mensaje: "Ese punto está fuera de Valledupar." };
  const supabase = await crearClienteServidor();
  const comuna = await comunaDelPunto(supabase, lat, lon);
  const { error } = await supabase
    .from("barrios")
    .update({ lat, lon, comuna, ubicacion_fuente: "manual", ubicacion_confirmada: true, ubicado_at: new Date().toISOString() })
    .eq("nombre", nombre)
    .is("igual_a", null);
  if (error) return { ok: false, mensaje: "No se pudo guardar. Intente de nuevo." };
  refresh();
  return { ok: true, comuna };
}

export async function confirmarUbicacionBarrio(nombre: string): Promise<{ ok: boolean; mensaje?: string }> {
  if (!nombreValido(nombre)) return { ok: false, mensaje: "Datos no válidos." };
  const supabase = await crearClienteServidor();
  const { error } = await supabase.from("barrios").update({ ubicacion_confirmada: true }).eq("nombre", nombre).not("lat", "is", null);
  if (error) return { ok: false, mensaje: "No se pudo guardar. Intente de nuevo." };
  refresh();
  return { ok: true };
}

/** Confirma de una vez varios barrios que ya tienen punto (los revisó sobre el satélite). */
export async function confirmarUbicacionBarrios(nombres: string[]): Promise<{ ok: boolean; mensaje?: string; confirmados?: number }> {
  if (!Array.isArray(nombres) || nombres.length === 0 || nombres.length > 300 || !nombres.every(nombreValido))
    return { ok: false, mensaje: "Datos no válidos." };
  const supabase = await crearClienteServidor();
  const { data, error } = await supabase
    .from("barrios")
    .update({ ubicacion_confirmada: true })
    .in("nombre", nombres)
    .not("lat", "is", null)
    .eq("ubicacion_confirmada", false)
    .select("nombre");
  if (error) return { ok: false, mensaje: "No se pudo guardar. Intente de nuevo." };
  refresh();
  return { ok: true, confirmados: data.length };
}

export type ResultadoUbicar = { ok: boolean; mensaje: string; comuna?: string | null; gasto?: Gasto };

/** El asistente propone dónde queda el barrio. Queda SIN confirmar hasta que la administradora lo revise. */
export async function ubicarBarrioConAsistente(nombre: string): Promise<ResultadoUbicar> {
  if (!nombreValido(nombre)) return { ok: false, mensaje: "Datos no válidos." };
  const supabase = await crearClienteServidor();
  const { data: esAdmin } = await supabase.rpc("soy_admin");
  if (esAdmin !== true) return { ok: false, mensaje: "No tiene permiso." };
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, mensaje: "El asistente no está configurado." };

  const { data: barrio } = await supabase.from("barrios").select("nombre,igual_a,ubicacion_confirmada").eq("nombre", nombre).maybeSingle();
  if (!barrio || barrio.igual_a) return { ok: false, mensaje: "Ese barrio no existe." };
  if (barrio.ubicacion_confirmada) return { ok: false, mensaje: "Ya tiene una ubicación confirmada." };
  const { data: variantes } = await supabase.from("barrios").select("nombre").eq("igual_a", nombre);
  const nombres = [nombre, ...(variantes ?? []).map((v) => v.nombre as string)];

  // Pistas: puestos ubicados donde vota la gente del barrio (solo nombres de lugares y cantidades).
  const { data: votos } = await supabase.from("personas").select("puesto_votacion").in("barrio", nombres).not("puesto_votacion", "is", null);
  const cuenta = new Map<string, number>();
  for (const v of votos ?? []) cuenta.set(v.puesto_votacion as string, (cuenta.get(v.puesto_votacion as string) ?? 0) + 1);
  const { data: puestos } = cuenta.size
    ? await supabase.from("puestos_votacion").select("nombre,lat,lon").in("nombre", [...cuenta.keys()]).not("lat", "is", null)
    : { data: [] };
  const pistas = (puestos ?? []).map((p) => ({ nombre: p.nombre as string, lat: p.lat as number, lon: p.lon as number, personas: cuenta.get(p.nombre as string) ?? 0 }));

  let resultado;
  try {
    resultado = await ubicarBarrio(nombre, nombres.slice(1), pistas);
  } catch (e) {
    console.error("[ubicar barrio]", nombre, e instanceof Error ? e.message : e);
    return { ok: false, mensaje: "El asistente no respondió. Intente de nuevo." };
  }
  const { propuesta, gasto } = resultado;
  const fuentes = propuesta.fuentes.length ? ` Fuentes: ${propuesta.fuentes.join(" · ")}` : "";
  // Comuna según las fuentes ("rural" = fuera de las comunas; "desconocida" = no se sabe).
  const comunaFuente = propuesta.comuna.startsWith("Comuna") ? propuesta.comuna : null;
  console.log(`[ubicar barrio] ${nombre}: ${propuesta.ok ? propuesta.confianza : "sin punto"} · ${propuesta.comuna} · ${gasto.busquedas} búsquedas · US$${gasto.usd.toFixed(4)}`);

  let lat: number | null = null;
  let lon: number | null = null;
  let comuna: string | null = comunaFuente;
  let aviso = "";
  if (propuesta.ok) {
    const comunaPunto = await comunaDelPunto(supabase, propuesta.lat, propuesta.lon);
    if (comunaFuente && comunaPunto !== comunaFuente && propuesta.confianza === "baja") {
      // Una estimación que cae en otra comuna engañaría en el mapa: se deja solo la comuna.
      aviso = ` (El punto aproximado caía en ${comunaPunto ?? "zona rural"}; se descartó y se dejó la comuna de las fuentes.)`;
    } else {
      lat = propuesta.lat;
      lon = propuesta.lon;
      comuna = comunaPunto ?? comunaFuente;
      if (comunaFuente && comunaPunto && comunaPunto !== comunaFuente) aviso = ` (Las fuentes dicen ${comunaFuente}, pero el punto queda en ${comunaPunto}: revisar.)`;
    }
  }
  if (lat === null && !comuna && propuesta.comuna !== "rural") {
    await supabase.from("barrios").update({ ubicacion_nota: `No encontrado: ${propuesta.explicacion}${fuentes}`.slice(0, 1500) }).eq("nombre", nombre).is("lat", null);
    refresh();
    return { ok: false, mensaje: propuesta.explicacion, gasto };
  }
  const nota = (propuesta.ok && lat !== null ? `Confianza ${propuesta.confianza}. ` : "Sin punto exacto; comuna según las fuentes. ") + propuesta.explicacion + aviso + fuentes;
  const { error } = await supabase
    .from("barrios")
    .update({
      lat,
      lon,
      comuna,
      ubicacion_fuente: "asistente",
      ubicacion_confirmada: false,
      ubicacion_nota: nota.slice(0, 1500),
      ubicado_at: new Date().toISOString(),
    })
    .eq("nombre", nombre)
    .eq("ubicacion_confirmada", false);
  if (error) return { ok: false, mensaje: "No se pudo guardar la propuesta.", gasto };
  refresh();
  return { ok: true, mensaje: propuesta.explicacion, comuna, gasto };
}
