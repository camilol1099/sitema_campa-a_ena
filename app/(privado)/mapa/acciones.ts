"use server";

import { refresh } from "next/cache";
import { comunaDe, type ComunaBD } from "@/lib/mapa";
import { rutaPersona } from "@/lib/rutas";
import { crearClienteServidor } from "@/lib/supabase/server";
import type { TipoReferente } from "@/lib/ejes";

// Acciones del mapa. Todo pasa por la sesión de la administradora (RLS).

export type PersonaDePuesto = {
  id: string;
  nombre: string;
  mesa: number | null;
  barrio: string | null;
  lider: string | null;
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
    return { id: p.id, nombre: p.nombre, mesa: p.mesa, barrio: p.barrio, lider: r?.nombre ?? null, href: rutaPersona(p.id, r) };
  });
}

// Valledupar y sus corregimientos: un clic fuera de esta zona es un error.
const dentroDelMunicipio = (lat: number, lon: number) => lat > 9.8 && lat < 11.0 && lon > -73.9 && lon < -72.8;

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
