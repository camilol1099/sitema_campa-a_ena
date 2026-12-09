import { describe, expect, it } from "vitest";
import { nombresParecidos, palabrasClave } from "@/lib/catalogos";

const LISTA = ["Los Mayales", "Villa Ligia 2", "Villa Ligia", "Primavera", "Primavera 2", "San Fernando", "Nuevo Milenio", "La Nevada"];

describe("nombresParecidos", () => {
  it("ignora «urbanización», «barrio», artículos y tildes", () => {
    expect(nombresParecidos(LISTA, "Urb. Los Mayales")).toEqual(["Los Mayales"]);
    expect(nombresParecidos(LISTA, "barrio la nevada")).toEqual(["La Nevada"]);
  });
  it("trata los números romanos como cifras", () => {
    expect(palabrasClave("Villa Ligia II")).toEqual(["villa", "ligia", "2"]);
    expect(nombresParecidos(LISTA, "Villa Ligia II")).toEqual(["Villa Ligia 2"]);
  });
  it("encuentra errores de digitación", () => {
    expect(nombresParecidos(LISTA, "San Fernado")).toEqual(["San Fernando"]);
    expect(nombresParecidos(LISTA, "Nuevo Milenium")).toEqual(["Nuevo Milenio"]);
  });
  it("no confunde barrios distintos ni devuelve el idéntico", () => {
    expect(nombresParecidos(LISTA, "Primavera 3")).toEqual([]);
    expect(nombresParecidos(LISTA, "Villa Ligia 4")).toEqual([]);
    expect(nombresParecidos(LISTA, "Los Mayales")).toEqual([]);
    expect(nombresParecidos(LISTA, "Garupal")).toEqual([]);
    expect(nombresParecidos(LISTA, "Ab")).toEqual([]);
  });
});
