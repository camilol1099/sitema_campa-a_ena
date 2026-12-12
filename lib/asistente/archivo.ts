import { detectarFormatoCampana } from "../campana";
import type { FilaArchivo } from "../importacion";
import { textoCelda } from "../importacion";

// Lectura del Excel o CSV EN EL NAVEGADOR (SheetJS). El archivo no se sube ni
// se guarda: sus filas quedan solo en memoria mientras el panel está abierto.
// El primer resumen solo incluye hojas, encabezados y cantidades.

export const MAX_BYTES = 10 * 1024 * 1024;
export const MAX_FILAS = 5000;

export type Hoja = {
  nombre: string;
  encabezados: string[];
  filas: FilaArchivo[];
  /** Fila del Excel donde están los encabezados (1 = primera). */
  filaEncabezado: number;
};
export type Libro = { nombre: string; hojas: Hoja[] };

// La fila de encabezados: la primera (de las 30 primeras) con casi tantas
// celdas de texto como la fila más llena.
function filaDeEncabezados(aoa: unknown[][]): number {
  const llenas = (f: unknown[]) => f.filter((c) => typeof c === "string" && c.trim()).length;
  const muestra = aoa.slice(0, 30);
  const max = Math.max(0, ...muestra.map(llenas));
  const i = muestra.findIndex((f) => llenas(f) >= Math.max(2, Math.ceil(max * 0.6)));
  return i < 0 ? 0 : i;
}

function nombresUnicos(fila: unknown[]): string[] {
  const vistos = new Set<string>();
  return fila.map((c, i) => {
    const base = textoCelda(c) || `Columna ${i + 1}`;
    let nombre = base;
    for (let n = 2; vistos.has(nombre); n++) nombre = `${base} (${n})`;
    vistos.add(nombre);
    return nombre;
  });
}

export async function leerArchivo(archivo: File): Promise<Libro> {
  if (!/\.(xlsx?|csv)$/i.test(archivo.name)) throw new Error("Seleccione un archivo .xlsx, .xls o .csv.");
  if (!archivo.size) throw new Error("El archivo está vacío.");
  if (archivo.size > MAX_BYTES) throw new Error("El archivo es muy grande (máximo 10 MB).");
  const XLSX = await import("xlsx");
  const esCsv = /\.csv$/i.test(archivo.name);
  const wb = esCsv
    ? XLSX.read(await archivo.text(), { type: "string", raw: true })
    : XLSX.read(await archivo.arrayBuffer(), { type: "array", cellDates: true });

  const hojas: Hoja[] = [];
  for (const nombre of wb.SheetNames) {
    const ws = wb.Sheets[nombre];
    if (!ws?.["!ref"]) continue;
    const inicio = XLSX.utils.decode_range(ws["!ref"]).s.r; // fila donde empieza la hoja (0 = fila 1)
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: null, raw: true, blankrows: true });
    if (!aoa.length) continue;
    const iEnc = filaDeEncabezados(aoa);
    const encabezados = nombresUnicos(aoa[iEnc] ?? []);
    const datos = aoa.slice(iEnc + 1);
    // Sin las filas vacías del final.
    while (datos.length && (datos.at(-1) ?? []).every((c) => textoCelda(c) === "")) datos.pop();
    const filas = datos.map((f) => Object.fromEntries(encabezados.map((e, j) => [e, f[j] ?? null])));
    hojas.push({ nombre, encabezados, filas, filaEncabezado: inicio + iEnc + 1 });
  }
  if (!hojas.length) throw new Error("El archivo no tiene datos.");
  return { nombre: archivo.name, hojas };
}

/** Resumen para el asistente: nunca el archivo completo. */
export function resumenArchivo(libro: Libro): string {
  const partes = [`[Archivo adjunto: "${libro.nombre}". Solo ves este resumen; el archivo completo queda en el navegador.]`];
  for (const h of libro.hojas.slice(0, 10)) {
    const conDatos = h.filas.filter((f) => Object.values(f).some((v) => textoCelda(v) !== ""));
    // Formato de la campaña: lo entiende el código; al modelo no le hacen falta filas de ejemplo.
    if (detectarFormatoCampana(h.encabezados)) {
      partes.push(`Hoja "${h.nombre}": formato de campaña reconocido (${conDatos.length} filas de datos). Para importarla usa filtrar_importacion; no hace falta mapear.`);
      continue;
    }
    const cabecera = JSON.stringify(h.encabezados);
    const linea = `Hoja "${h.nombre}": ${conDatos.length} filas de datos. Encabezados (fila ${h.filaEncabezado}): ${cabecera}.`;
    // Se reserva espacio para los 4.000 caracteres de la pregunta y las demás hojas.
    partes.push(partes.join("\n").length + linea.length < 14000
      ? linea : `Hoja "${h.nombre}": demasiadas columnas para resumir. Sugiera Importar Excel manualmente.`);
  }
  if (libro.hojas.length > 10) partes.push(`(Hay ${libro.hojas.length - 10} hojas más.)`);
  return partes.join("\n");
}

/** Encabezados de cada hoja: el servidor los usa para revisar el mapeo. */
export const encabezadosPorHoja = (libro: Libro) =>
  Object.fromEntries(libro.hojas.map((h) => [h.nombre, h.encabezados]));
