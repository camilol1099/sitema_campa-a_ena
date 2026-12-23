import { cache } from "react";
import { porLotes, porPaginas } from "./paginacion";
import { crearClienteServidor } from "@/lib/supabase/server";
import { CATALOGOS, type Catalogo, type Catalogos } from "./catalogos";
import { NOMBRE_SIN_LIDER } from "./sin-lider";
import type { TipoReferente } from "./ejes";
import { CANDIDATO, LISTA, type Metas, type PersonasDeReferente as PersonasPorReferente, type PuestoAnalisis, type PuestoSinCodigo, type VotosCandidato, type VotosLista } from "./electoral";
import type { BarrioBD, ComunaBD, PorReferente, PuestoBD, ReferenteMapa } from "./mapa";
import type {
  CifrasEje,
  EventoHistorial,
  PanelBarrio,
  PanelCalidad,
  PanelReferente,
  PanelTotal,
  Persona,
  PersonaDeReferente,
  ReferenteFicha,
  ReferenteResumen,
  VinculoDePersona,
} from "./tipos";

// Todas las consultas usan la sesión del usuario: RLS decide qué puede ver.
// Si algo falla se lanza el error para que la pantalla lo muestre, en vez de
// enseñar listas vacías que parezcan datos reales.

function revisar<T>(r: { data: T | null; error: { message: string } | null }) {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

const COLUMNAS_RESUMEN =
  "id,tipo,nombre,barrio,empresa,zona_influencia,total_personas,cedula";

// Se usa en la barra superior y en la página: cache() evita consultar dos veces.
export const todosLosReferentes = cache(
  async (): Promise<ReferenteResumen[]> => {
    const supabase = await crearClienteServidor();
    return porPaginas<ReferenteResumen>((desde, hasta) =>
      supabase.from("referentes_resumen").select(COLUMNAS_RESUMEN).order("nombre").order("id").range(desde, hasta),
    );
  },
);

export async function cifrasEje(tipo: TipoReferente): Promise<CifrasEje> {
  const supabase = await crearClienteServidor();
  const filas = revisar<CifrasEje[]>(
    await supabase.rpc("cifras_eje", { p_tipo: tipo }),
  );
  return filas[0]!;
}

// Ficha corta: sin celular ni dirección (se guardan, pero no se muestran).
export async function referente(id: string): Promise<ReferenteFicha | null> {
  const supabase = await crearClienteServidor();
  return revisar(
    await supabase
      .from("referentes")
      .select(
        "id,tipo,nombre,cedula,barrio,municipio,puesto_votacion,mesa,municipio_verificacion,coordinador,empresa,zona_influencia",
      )
      .eq("id", id)
      .maybeSingle(),
  );
}

export async function personasDeReferente(
  id: string,
): Promise<PersonaDeReferente[]> {
  const supabase = await crearClienteServidor();
  return porPaginas<PersonaDeReferente>((desde, hasta) =>
    supabase.rpc("personas_de_referente", { p_referente: id }).order("nombre").order("id").range(desde, hasta),
  );
}

export async function persona(id: string): Promise<{
  persona: Persona;
  vinculos: VinculoDePersona[];
  historial: EventoHistorial[];
} | null> {
  const supabase = await crearClienteServidor();

  const p = revisar<Persona | null>(
    await supabase
      .from("personas")
      .select(
        "id,nombre,cedula,celular,direccion,barrio,municipio_verificacion,puesto_votacion,mesa,observaciones,autorizacion_datos,fecha_autorizacion,origen,created_at",
      )
      .eq("id", id)
      .maybeSingle(),
  );
  if (!p) return null;

  // referentes!inner devuelve un solo referente por vínculo (llave foránea).
  const vinculos = revisar(
    await supabase
      .from("vinculos")
      .select("id,coordinador,fecha_vinculo,nota,referente:referentes!inner(id,nombre,tipo)")
      .eq("persona_id", id)
      .eq("activo", true)
      .order("fecha_vinculo")
      .overrideTypes<VinculoDePersona[], { merge: false }>(),
  );

  // Historial de la persona y de todos sus vínculos (incluidos los inactivos).
  const todosVinculos = revisar<{ id: string }[]>(
    await supabase.from("vinculos").select("id").eq("persona_id", id),
  );
  const [deLaPersona, deSusVinculos] = await Promise.all([
    supabase
      .from("historial")
      .select("id,tabla,registro_id,accion,cambios,fecha")
      .eq("tabla", "personas")
      .eq("registro_id", id)
      .order("fecha", { ascending: false })
      .limit(15),
    todosVinculos.length
      ? supabase
          .from("historial")
          .select("id,tabla,registro_id,accion,cambios,fecha")
          .eq("tabla", "vinculos")
          .in(
            "registro_id",
            todosVinculos.map((v) => v.id),
          )
          .order("fecha", { ascending: false })
          .limit(15)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const historial = [
    ...revisar<EventoHistorial[]>(deLaPersona),
    ...revisar<EventoHistorial[]>(deSusVinculos),
  ]
    .sort((a, b) => b.fecha.localeCompare(a.fecha))
    .slice(0, 15);

  return { persona: p, vinculos, historial };
}

// ---------- Catálogos (barrios, municipios, puestos) ----------
// Listas cortas: se cargan completas para los formularios.
export const catalogos = cache(async (): Promise<Catalogos> => {
  const supabase = await crearClienteServidor();
  const cats = Object.keys(CATALOGOS) as Catalogo[];
  const listas = await Promise.all(
    cats.map(async (c) =>
      (await porPaginas<{ nombre: string }>((desde, hasta) =>
        supabase.from(CATALOGOS[c].tabla).select("nombre").order("nombre").range(desde, hasta),
      )).map((f) => f.nombre),
    ),
  );
  return Object.fromEntries(cats.map((c, i) => [c, listas[i]])) as Catalogos;
});

// ---------- Panel de avance ----------
// Vistas panel_* (security_invoker): RLS sigue protegiendo los datos.

export async function panelTotales(): Promise<PanelTotal[]> {
  const supabase = await crearClienteServidor();
  return revisar(
    await supabase.from("panel_totales").select("tipo,referentes,personas"),
  );
}

export async function panelReferentes(): Promise<PanelReferente[]> {
  const supabase = await crearClienteServidor();
  return porPaginas<PanelReferente>((desde, hasta) =>
    supabase.from("panel_referentes").select("id,nombre,tipo,total_personas").order("id").range(desde, hasta),
  );
}

export async function panelBarrios(): Promise<PanelBarrio[]> {
  const supabase = await crearClienteServidor();
  return porPaginas<PanelBarrio>((desde, hasta) =>
    supabase.from("panel_barrios").select("barrio,sin_barrio,personas").order("barrio").order("sin_barrio").range(desde, hasta),
  );
}

export async function panelCalidad(): Promise<PanelCalidad> {
  const supabase = await crearClienteServidor();
  return revisar(
    await supabase
      .from("panel_calidad")
      .select("sin_cedula,sin_barrio,sin_puesto,sin_verificar,sin_vinculo,varios_referentes")
      .single(),
  );
}

// ---------- Panel de Revisión ----------
// Personas que el sistema no sabe resolver solo: sin líder (con "Sin líder
// asignado"), cédula fuera de la regla (6 a 10 dígitos) y cédula repetida en el
// Excel (quedaron sin cédula y con una observación). Ella las corrige ahí mismo.
export type PersonaRevision = {
  id: string;
  nombre: string;
  cedula: string | null;
  celular: string | null;
  direccion: string | null;
  barrio: string | null;
  observaciones: string | null;
  referentes: { id: string; nombre: string }[];
};
export type Revision = {
  sinLiderId: string | null;
  sinLider: PersonaRevision[];
  cedulaInvalida: PersonaRevision[];
  repetidaExcel: PersonaRevision[];
};

const COLUMNAS_REVISION = "id,nombre,cedula,celular,direccion,barrio,observaciones";
/** Marca que dejó la importación del Excel cuando la cédula estaba repetida. */
export const MARCA_REPETIDA = "Cédula % repetida en el Excel%";
/** Marca que deja la importación cuando la cédula del Excel no era válida (la persona queda sin cédula). */
export const MARCA_NO_VALIDA = "Cédula no válida en el Excel%";

// La barra solo necesita contar identificadores. Los datos personales y vínculos
// se leen exclusivamente cuando se abre Revisión. Ambos comparten este índice.
export const pendientesRevision = cache(async () => {
  const supabase = await crearClienteServidor();
  type Id = { id: string };
  const sinAsignar = async () => {
    const referentes = await todosLosReferentes();
    const id = referentes.find((r) => r.tipo === "lider" && r.nombre === NOMBRE_SIN_LIDER)?.id ?? null;
    const filas = id ? await porPaginas<{ persona_id: string }>((desde, hasta) =>
      supabase.from("vinculos").select("persona_id").eq("referente_id", id)
        .eq("activo", true).order("persona_id").range(desde, hasta),
    ) : [];
    return { id, personas: filas.map((v) => ({ id: v.persona_id })) };
  };
  const conMarca = (marca: string) => porPaginas<Id>((desde, hasta) =>
    supabase.from("personas").select("id").is("cedula", null).ilike("observaciones", marca)
      .order("id").range(desde, hasta),
  );
  const [sinLider, invalidas, repetidaExcel, noValidasExcel] = await Promise.all([
    sinAsignar(),
    porPaginas<Id>((desde, hasta) =>
      supabase.from("personas").select("id").not("cedula", "is", null)
        .filter("cedula", "not.match", "^[0-9]{6,10}$").order("id").range(desde, hasta),
    ),
    conMarca(MARCA_REPETIDA),
    conMarca(MARCA_NO_VALIDA),
  ]);
  return {
    sinLiderId: sinLider.id,
    sinLider: sinLider.personas,
    cedulaInvalida: [...invalidas, ...noValidasExcel],
    repetidaExcel,
  };
});

export const revision = cache(async (): Promise<Revision> => {
  const [supabase, indice] = await Promise.all([crearClienteServidor(), pendientesRevision()]);
  type Fila = Omit<PersonaRevision, "referentes"> & {
    vinculos: { activo: boolean; referente: { id: string; nombre: string } | null }[];
  };
  const ids = [...indice.sinLider, ...indice.cedulaInvalida, ...indice.repetidaExcel].map((p) => p.id);
  const filas = await porLotes<Fila>(ids, async (lote) =>
    revisar(await supabase.from("personas").select(`${COLUMNAS_REVISION},vinculos(activo,referente:referentes(id,nombre))`)
      .in("id", lote).overrideTypes<Fila[], { merge: false }>()),
  );
  const porId = new Map<string, PersonaRevision>();
  for (const { vinculos, ...persona } of filas) {
    const referentes = vinculos.flatMap((v) => v.activo && v.referente ? [v.referente] : []);
    porId.set(persona.id, { ...persona, referentes });
  }
  const grupo = (lista: { id: string }[]) =>
    lista.map((p) => porId.get(p.id)).filter((p): p is PersonaRevision => !!p)
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es") || a.id.localeCompare(b.id));
  return {
    sinLiderId: indice.sinLiderId,
    sinLider: grupo(indice.sinLider),
    cedulaInvalida: grupo(indice.cedulaInvalida),
    repetidaExcel: grupo(indice.repetidaExcel),
  };
});

// Mapa: comunas, barrios, puestos y distribución por referente.
export async function datosMapa(): Promise<{
  puestos: PuestoBD[];
  comunas: ComunaBD[];
  barrios: BarrioBD[];
  porReferente: PorReferente[];
  referentes: ReferenteMapa[];
}> {
  const supabase = await crearClienteServidor();
  const [puestos, c, barrios, r, refs] = await Promise.all([
    porPaginas<PuestoBD>((desde, hasta) => supabase.rpc("mapa_puestos").range(desde, hasta)),
    supabase.from("comunas").select("nombre,geometria,fuente,nota").order("nombre"),
    porPaginas<BarrioBD>((desde, hasta) => supabase.rpc("mapa_barrios").range(desde, hasta)),
    porPaginas<PorReferente>((desde, hasta) => supabase.rpc("mapa_por_referente").range(desde, hasta)),
    todosLosReferentes(),
  ]);
  const porReferente = r.map((x) => ({
    ...x,
    personas: Number(x.personas),
  }));
  // Solo los referentes que tienen personas, con su total.
  const total = new Map<string, number>();
  for (const x of porReferente) total.set(x.referente_id, (total.get(x.referente_id) ?? 0) + x.personas);
  const referentes = refs
    .filter((x) => total.has(x.id))
    .map(({ id, nombre, tipo }) => ({ id, nombre, tipo, personas: total.get(id)! }));
  return {
    puestos: puestos.map((x) => ({ ...x, personas: Number(x.personas) })),
    comunas: revisar(c as { data: ComunaBD[] | null; error: { message: string } | null }),
    barrios: barrios.map((x) => ({ ...x, personas: Number(x.personas) })).filter((x) => x.personas > 0),
    porReferente,
    referentes,
  };
}

// Análisis electoral: resultados oficiales por puesto y cuántas personas registradas votan en cada uno (solo cifras).
export async function datosAnalisis() {
  const supabase = await crearClienteServidor();
  const [puestos, listas, candidatos, sinPuesto, metas, porReferente, referentes] = await Promise.all([
    supabase.rpc("analisis_puestos", { p_lista: LISTA, p_candidato: CANDIDATO }),
    supabase.rpc("analisis_listas"),
    supabase.rpc("analisis_candidatos", { p_lista: LISTA }),
    supabase.rpc("analisis_sin_puesto"),
    supabase.from("metas_puesto").select("codigo,meta"),
    porPaginas<PersonasPorReferente>((desde, hasta) => supabase.rpc("analisis_referentes").range(desde, hasta)),
    todosLosReferentes(),
  ]);
  return {
    puestos: revisar<PuestoAnalisis[]>(puestos),
    listas: revisar<VotosLista[]>(listas),
    candidatos: revisar<VotosCandidato[]>(candidatos),
    sinPuesto: revisar<PuestoSinCodigo[]>(sinPuesto),
    metas: Object.fromEntries(revisar<{ codigo: string; meta: number }[]>(metas).map((m) => [m.codigo, m.meta])) as Metas,
    porReferente,
    referentes: referentes.map(({ id, nombre }) => ({ id, nombre })),
  };
}
