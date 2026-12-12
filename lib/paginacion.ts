type Respuesta = { data: unknown; error: { message: string } | null };

/** El servidor limita cada respuesta a 1.000 registros. La consulta debe tener orden estable. */
export async function porPaginas<T>(pedir: (desde: number, hasta: number) => PromiseLike<Respuesta>): Promise<T[]> {
  const filas: T[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await pedir(desde, desde + 999);
    if (error) throw new Error(error.message);
    if (!Array.isArray(data)) throw new Error("No se recibió la lista completa.");
    filas.push(...data);
    if (data.length < 1000) return filas;
  }
}

/** Evita URLs enormes en los filtros IN de UUID y limita las peticiones simultáneas. */
export async function porLotes<T>(ids: string[], pedir: (lote: string[]) => Promise<T[]>): Promise<T[]> {
  const unicos = [...new Set(ids)];
  const filas: T[] = [];
  const tamano = 80;
  const paralelo = 4;
  for (let inicio = 0; inicio < unicos.length; inicio += tamano * paralelo) {
    const grupo = [];
    const fin = Math.min(inicio + tamano * paralelo, unicos.length);
    for (let i = inicio; i < fin; i += tamano) grupo.push(pedir(unicos.slice(i, i + tamano)));
    filas.push(...(await Promise.all(grupo)).flat());
  }
  return filas;
}
