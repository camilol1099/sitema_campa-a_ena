import { sinTildes } from "./filtros";

// Listas de barrios, municipios y puestos de votación (tablas de la base).
// Los formularios eligen de la lista; si no aparece, se puede agregar uno
// nuevo. Así un mismo barrio no queda escrito de varias formas.

export const CATALOGOS = {
  barrio: { tabla: "barrios", uno: "barrio", max: 80 },
  municipio: { tabla: "municipios", uno: "municipio", max: 80 },
  puesto_votacion: { tabla: "puestos_votacion", uno: "puesto de votación", max: 120 },
} as const;

export type Catalogo = keyof typeof CATALOGOS;
export type Catalogos = Record<Catalogo, string[]>;

export const CATALOGOS_VACIOS: Catalogos = { barrio: [], municipio: [], puesto_votacion: [] };

// Sufijo del campo oculto que indica "agregar como nuevo" (barrio_nuevo = "1").
export const SUFIJO_NUEVO = "_nuevo";

// Quita espacios al inicio, al final y dobles.
export const limpiarNombre = (t: string) => t.trim().replace(/\s+/g, " ");

// Palabras que van en minúscula dentro del nombre ("Primero de Mayo").
const CONECTORES = new Set(["de", "del", "la", "las", "el", "los", "y", "e", "en", "a", "al"]);

// Nombre nuevo con mayúscula inicial en cada palabra: "los milagros" →
// "Los Milagros", "VILLA DE LEYVA" → "Villa de Leyva". Las siglas cortas
// escritas en mayúscula se respetan ("IE", "II") salvo que todo el nombre
// venga en mayúscula.
export function formatearNombre(texto: string): string {
  const limpio = limpiarNombre(texto);
  const todoMayuscula = limpio === limpio.toUpperCase();
  return limpio
    .split(" ")
    .map((palabra, i) => {
      const esSigla = !todoMayuscula && palabra.length <= 3 && /\p{L}/u.test(palabra) && palabra === palabra.toUpperCase();
      if (esSigla) return palabra;
      const min = palabra.toLocaleLowerCase("es");
      if (i > 0 && CONECTORES.has(min)) return min;
      // primera letra en mayúscula (se salta números y signos: "(sur)" → "(Sur)")
      return min.replace(/\p{L}/u, (l) => l.toLocaleUpperCase("es"));
    })
    .join(" ");
}

// Clave para comparar: sin tildes, sin mayúsculas, sin puntos ni espacios de más.
// "San Martin", "SAN MARTÍN" y "san  martín" son el mismo barrio.
export const claveNombre = (t: string) =>
  sinTildes(limpiarNombre(t)).replace(/\./g, "").replace(/\s+/g, " ").trim();

// Busca un nombre en la lista sin importar tildes ni mayúsculas.
export function buscarEnLista(lista: string[], texto: string): string | null {
  const k = claveNombre(texto);
  if (!k) return null;
  return lista.find((n) => claveNombre(n) === k) ?? null;
}

// Opciones que coinciden con lo escrito (todas si no hay texto).
export function filtrarLista(lista: string[], texto: string): string[] {
  const k = claveNombre(texto);
  const orden = [...lista].sort((a, b) => a.localeCompare(b, "es"));
  if (!k) return orden;
  const empiezan = orden.filter((n) => claveNombre(n).startsWith(k));
  const contienen = orden.filter((n) => !claveNombre(n).startsWith(k) && claveNombre(n).includes(k));
  return [...empiezan, ...contienen];
}

// Letras (con tildes y ñ), números, espacios y . , - # ° º ' ( ) /
const PERMITIDOS = /^[\p{L}\p{N} .,\-#°º'()/]+$/u;

export function validarNombreNuevo(nombre: string, cat: Catalogo): string | null {
  const { uno, max } = CATALOGOS[cat];
  if (nombre.length < 2) return `El nombre del ${uno} es muy corto.`;
  if (nombre.length > max) return `El nombre del ${uno} es muy largo (máximo ${max} letras).`;
  if (!PERMITIDOS.test(nombre)) return `El nombre del ${uno} tiene caracteres no permitidos.`;
  if (!/\p{L}/u.test(nombre)) return `El nombre del ${uno} debe tener letras.`;
  return null;
}

// Lee un campo de catálogo del formulario.
// - Vacío → null.
// - Igual a uno de la lista (sin importar tildes o mayúsculas) → el de la lista.
// - Distinto y marcado como nuevo → se valida y se agrega con mayúscula
//   inicial (`nuevo`).
// - Distinto y sin marcar → error: debe elegirse de la lista.
export function leerCatalogo(
  formData: FormData,
  cat: Catalogo,
  lista: string[],
): { valor: string | null; nuevo: string | null; error: string | null } {
  const texto = limpiarNombre(String(formData.get(cat) ?? ""));
  if (!texto) return { valor: null, nuevo: null, error: null };

  const existente = buscarEnLista(lista, texto);
  if (existente) return { valor: existente, nuevo: null, error: null };

  if (formData.get(cat + SUFIJO_NUEVO) !== "1") {
    return {
      valor: null,
      nuevo: null,
      error: `Elige un ${CATALOGOS[cat].uno} de la lista o agrégalo como nuevo.`,
    };
  }
  const error = validarNombreNuevo(texto, cat);
  if (error) return { valor: null, nuevo: null, error };
  const nombre = formatearNombre(texto);
  return { valor: nombre, nuevo: nombre, error: null };
}

// ---------------------------------------------------------------------------
// Nombres parecidos: para avisar antes de agregar uno nuevo que quizá ya existe
// ("Urb. Los Mayales" ≈ "Los Mayales", "Villa Ligia II" ≈ "villa ligia 2").
// ---------------------------------------------------------------------------
const PALABRAS_VACIAS = new Set([
  "urbanizacion", "urb", "barrio", "b", "conjunto", "conj", "cerrado", "residencial", "ciudadela",
  "etapa", "sector", "el", "la", "los", "las", "de", "del", "y",
]);
const ROMANOS: Record<string, string> = { i: "1", ii: "2", iii: "3", iv: "4", v: "5", l: "1", ll: "2", lll: "3" };

/** Palabras importantes del nombre, sin tildes, sin «urbanización», «barrio», etc. y con números romanos como cifras. */
export function palabrasClave(texto: string): string[] {
  return claveNombre(texto)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((p) => p && !PALABRAS_VACIAS.has(p))
    .map((p) => ROMANOS[p] ?? p);
}

function distancia(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const fila = [i];
    for (let j = 1; j <= b.length; j++) {
      fila[j] = Math.min(prev[j]! + 1, fila[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = fila;
  }
  return prev[b.length]!;
}

/** Nombres de la lista que parecen el mismo lugar que lo escrito (máximo 5). No incluye el idéntico. */
export function nombresParecidos(lista: string[], texto: string): string[] {
  const p = palabrasClave(texto);
  const junto = p.join(" ");
  if (junto.length < 3) return [];
  const exacto = claveNombre(texto);
  const res: { n: string; d: number }[] = [];
  for (const n of lista) {
    if (claveNombre(n) === exacto) continue;
    const q = palabrasClave(n);
    const otro = q.join(" ");
    if (!otro) continue;
    // Los números distinguen barrios («Primavera» y «Primavera 2» son distintos).
    const num = (xs: string[]) => xs.filter((x) => /^\d+$/.test(x)).sort().join(",");
    if (num(p) !== num(q)) continue;
    // Mismas palabras importantes (en cualquier orden) o una letra de diferencia (errores de digitación).
    const mismas = p.length === q.length && p.every((x) => q.includes(x));
    const d = mismas ? 0 : junto.length >= 6 ? distancia(junto, otro) : 3;
    if (d <= (junto.length >= 10 ? 2 : 1)) res.push({ n, d });
  }
  return res.sort((a, b) => a.d - b.d || a.n.localeCompare(b.n, "es")).slice(0, 5).map((x) => x.n);
}
