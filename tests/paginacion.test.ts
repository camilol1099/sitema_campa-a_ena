import { describe, expect, it } from "vitest";
import { porLotes, porPaginas } from "@/lib/paginacion";

describe("Listas largas", () => {
  it.each([0, 999, 1000, 1001, 2503])("recupera %i filas en orden sin omisiones", async (n) => {
    const filas = Array.from({ length: n }, (_, i) => i);
    const llamadas: number[] = [];
    const recuperadas = await porPaginas<number>(async (desde, hasta) => {
      llamadas.push(desde);
      expect(hasta - desde).toBe(999);
      return { data: filas.slice(desde, hasta + 1), error: null };
    });
    expect(recuperadas).toEqual(filas);
    expect(llamadas).toHaveLength(Math.floor(n / 1000) + 1);
  });

  it("rechaza una página fallida en lugar de presentar totales incompletos", async () => {
    await expect(porPaginas(async (desde) => desde === 0
      ? { data: Array(1000).fill(1), error: null }
      : { data: null, error: { message: "fallo en página 2" } },
    )).rejects.toThrow("fallo en página 2");
  });

  it("agrupa identificadores únicos y limita el número de solicitudes simultáneas", async () => {
    const ids = Array.from({ length: 2503 }, (_, i) => String(i));
    let activas = 0;
    let maximo = 0;
    const recibidas = await porLotes([...ids, ...ids], async (lote) => {
      expect(lote.length).toBeLessThanOrEqual(80);
      maximo = Math.max(++activas, maximo);
      await Promise.resolve();
      activas--;
      return lote;
    });
    expect(recibidas).toEqual(ids);
    expect(maximo).toBe(4);
  });

  it("si falta un lote, no devuelve resultados parciales", async () => {
    await expect(porLotes(["1", "2"], async () => { throw new Error("fallo"); })).rejects.toThrow("fallo");
  });
});
