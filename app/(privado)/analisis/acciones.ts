"use server";

import { refresh } from "next/cache";
import { leerMeta } from "@/lib/electoral";
import { crearClienteServidor } from "@/lib/supabase/server";

/** Guarda, cambia o quita (texto vacío) la meta de un puesto. RLS: solo la administradora; queda en el historial. */
export async function guardarMeta(codigo: string, texto: string): Promise<{ ok: boolean; mensaje: string }> {
  if (typeof codigo !== "string" || typeof texto !== "string" || !/^\d{2}-\d{2}$/.test(codigo))
    return { ok: false, mensaje: "Datos no válidos." };
  const leida = leerMeta(texto);
  if (!leida.ok) return { ok: false, mensaje: leida.error };

  const supabase = await crearClienteServidor();
  const { data: puesto } = await supabase.from("puestos_electorales").select("codigo").eq("anio", 2023).eq("codigo", codigo).maybeSingle();
  if (!puesto) return { ok: false, mensaje: "No se encontró el puesto. Recargue la página." };

  const { error } = leida.meta === null
    ? await supabase.from("metas_puesto").delete().eq("codigo", codigo)
    : await supabase.from("metas_puesto").upsert({ codigo, meta: leida.meta }, { onConflict: "codigo" });
  if (error) return { ok: false, mensaje: "No se pudo guardar. Revise su conexión e intente de nuevo." };
  refresh();
  return { ok: true, mensaje: leida.meta === null ? "Meta quitada" : "Meta guardada" };
}
