import { describe, expect, it } from "vitest";
import { leerArchivo, resumenArchivo } from "@/lib/asistente/archivo";
import { leerEventos } from "@/lib/asistente/flujo";
import { filtroPalabras, personasPendientes } from "@/lib/filtros";
import { agruparPuestos, buscarLugares, type BarrioBD } from "@/lib/mapa";

describe("Búsqueda y revisión", () => {
  it("busca palabras desordenadas en campos distintos sin tildes", () => {
    const coincide = filtroPalabras("   jose   ANGELA  ");
    expect(coincide("Ángela", null, "San José")).toBe(true);
    expect(coincide("Ángela", null)).toBe(false);
    expect(filtroPalabras(" ")(null)).toBe(true);
  });

  it("cuenta una vez a quien tiene más de un pendiente", () => {
    expect(personasPendientes({ sinLider: [{ id: "a" }], cedulaInvalida: [{ id: "a" }], repetidaExcel: [{ id: "b" }] })).toBe(2);
  });

  it("encuentra variantes y direcciones del mapa sin alterar los conteos", () => {
    const b: BarrioBD = { nombre: "La Villa", nombres: ["Villa del Río"], comuna: "Comuna 3",
      personas: 9, lat: null, lon: null, fuente: null, confirmada: false, nota: null };
    const puestos = agruparPuestos([{ ...b, nombre: "Colegio", direccion: "Av. Bolívar", fuente: null }]);
    expect(buscarLugares([b], puestos, "rio 3")).toEqual({ barrios: [b], puestos: [] });
    expect(buscarLugares([b], puestos, "BOLIVAR colegio")).toEqual({ barrios: [], puestos });
    expect(buscarLugares([b], puestos, "xyz")).toEqual({ barrios: [], puestos: [] });
    expect(puestos[0]?.personas).toBe(9);
  });
});

describe("Importación local", () => {
  it("conserva ceros iniciales y columnas repetidas aunque ya exista el sufijo", async () => {
    const archivo = new File(["Nombre,Cédula,Dato,Dato (2),Dato\nEjemplo,00123456,1,2,3"], "lista.csv");
    const libro = await leerArchivo(archivo);
    expect(libro.hojas[0]?.filas[0]).toMatchObject({ "Cédula": "00123456", Dato: "1", "Dato (2)": "2", "Dato (3)": "3" });
    const resumen = resumenArchivo(libro);
    expect(resumen).toContain("1 filas");
    expect(resumen).not.toMatch(/00123456|Ejemplo/);
  });

  it("rechaza archivos vacíos y extensiones no compatibles", async () => {
    await expect(leerArchivo(new File([], "lista.csv"))).rejects.toThrow(/vacío/);
    await expect(leerArchivo(new File(["texto"], "lista.txt"))).rejects.toThrow(/csv/);
  });

  it("no sobrepasa el espacio reservado para el resumen de un libro ancho", () => {
    const hojas = Array.from({ length: 10 }, (_, i) => ({
      nombre: String(i), encabezados: Array(200).fill("Campo".repeat(10)), filaEncabezado: 1, filas: [],
    }));
    expect(resumenArchivo({ nombre: "lista.xlsx", hojas }).length).toBeLessThan(16000);
  });
});

async function eventos(texto: string) {
  const bytes = new TextEncoder().encode(texto);
  const flujo = new ReadableStream<Uint8Array>({
    start(c) {
      for (const byte of bytes) c.enqueue(Uint8Array.of(byte));
      c.close();
    },
  });
  const salida = [];
  for await (const e of leerEventos(flujo)) salida.push(e);
  return salida;
}

describe("Respuestas del asistente", () => {
  it("lee eventos partidos a mitad de un acento y el final sin salto de línea", async () => {
    const respuesta = { tipo: "texto", texto: "Revisión" };
    expect(await eventos(JSON.stringify(respuesta) + '\n\n{"tipo":"fin"}')).toEqual([respuesta]);
  });
  it("detecta una desconexión aunque se haya recibido texto", async () => {
    await expect(eventos('{"tipo":"texto","texto":"parcial"}\n')).rejects.toThrow(/incompleta/);
  });
  it("conserva errores de la API anteriores al primer texto", async () => {
    expect(await eventos('{"tipo":"error","texto":"Sin conexión"}\n{"tipo":"fin"}\n')).toEqual([{ tipo: "error", texto: "Sin conexión" }]);
  });
});
