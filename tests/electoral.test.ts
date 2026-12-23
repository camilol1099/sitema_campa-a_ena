import { describe, expect, it } from "vitest";
import { LISTA, avanceDePuesto, faltanParaOtraCurul, leerMeta, marcarDudosos, porComuna, posicionEnLista, puestosDeReferente, referentesDePuesto, resumenMetas, repartirCurules, type PuestoAnalisis } from "@/lib/electoral";

// Votos oficiales del Concejo de Valledupar, 2023 (Registraduría).
const L2023 = Object.entries({
  "PARTIDO LIBERAL": 23421, "LA U": 21512, CONSERVADOR: 21350, "CAMBIO RADICAL": 16734, MAIS: 13589, [LISTA]: 12220,
  INDEPENDIENTES: 11507, ASI: 9858, "CENTRO DEMOCRÁTICO": 9023, "EN MARCHA": 7759, "DEMÓCRATA": 5888, "PACTO HISTORICO": 4473,
  ECOLOGISTA: 3895, "GENTE EN MOVIMIENTO": 1968, "NUEVA FUERZA": 1879, "LA FUERZA DE LA PAZ": 837,
  "VOTOS EN BLANCO": 10107, "VOTOS NULOS": 5281, "VOTOS NO MARCADOS": 7349,
}).map(([lista, votos]) => ({ lista, votos }));

describe("curules", () => {
  it("repite el resultado real de 2023", () => {
    const r = repartirCurules(L2023);
    expect(r.validos).toBe(176020);
    expect(Object.fromEntries(r.filas.filter((f) => f.curules).map((f) => [f.lista, f.curules]))).toEqual({
      "PARTIDO LIBERAL": 3, "LA U": 3, CONSERVADOR: 3, "CAMBIO RADICAL": 2, MAIS: 2, [LISTA]: 1, INDEPENDIENTES: 1, ASI: 1, "CENTRO DEMOCRÁTICO": 1, "EN MARCHA": 1,
    });
  });
  it("los votos que faltan son justo los necesarios", () => {
    const n = faltanParaOtraCurul(L2023, LISTA)!;
    const con = (mas: number) => repartirCurules(L2023.map((l) => (l.lista === LISTA ? { ...l, votos: l.votos + mas } : l))).filas.find((f) => f.lista === LISTA)!.curules;
    expect(con(n)).toBe(2);
    expect(con(n - 1)).toBe(1);
    expect(n).toBeGreaterThan(1300);
    expect(n).toBeLessThan(1450);
  });
  it("sin datos no falla", () => {
    expect(repartirCurules([]).filas).toEqual([]);
    expect(faltanParaOtraCurul([], LISTA)).toBeNull();
  });
});

it("posición dentro de la lista", () => {
  expect(posicionEnLista([{ candidato: "B", votos: 1651 }, { candidato: "A", votos: 1665 }], "B")).toEqual({ posicion: 2, votos: 1651, detrasDelPrimero: 14 });
  expect(posicionEnLista([], "B")).toBeNull();
});

it("marca las sedes que comparten el nombre de un puesto sin asignar", () => {
  const p = (nombre: string): PuestoAnalisis => ({ codigo: nombre, nombre, comuna: null, mesas: 1, validos: 1, lista: 1, candidato: 1, personas: 0 });
  const r = marcarDudosos([p("I.E. RAFAEL VALLE MEZA"), p("IE RAFAEL VALLE MEZA"), p("GUACOCHE")], [{ nombre: "IE RAFAEL VALLE MEZA", personas: 76 }]);
  expect(r.map((x) => !!x.dudoso)).toEqual([true, true, false]);
});

it("suma por comuna y deja los corregimientos al final", () => {
  const p = (comuna: string | null, candidato: number): PuestoAnalisis => ({ codigo: "x", nombre: "x", comuna, mesas: 1, validos: 100, lista: 10, candidato, personas: 5 });
  const r = porComuna([p(null, 1), p("Comuna 2", 2), p("Comuna 1", 3), p("Comuna 2", 4)]);
  expect(r.map((g) => [g.comuna, g.candidato])).toEqual([["Comuna 1", 3], ["Comuna 2", 6], ["Corregimientos y otros", 1]]);
});

describe("metas y avance", () => {
  const p = (codigo: string, personas: number, dudoso = false): PuestoAnalisis => ({ codigo, nombre: codigo, comuna: null, mesas: 1, validos: 1, lista: 1, candidato: 1, personas, dudoso });
  const puestos = [p("01-01", 30), p("01-02", 50), p("01-03", 5), p("02-05", 0, true)];
  const metas = { "01-01": 120, "01-02": 40, "02-05": 90 };

  it("lee la meta escrita", () => {
    expect(leerMeta(" 1.200 ")).toEqual({ ok: true, meta: 1200 });
    expect(leerMeta("85")).toEqual({ ok: true, meta: 85 });
    expect(leerMeta("")).toEqual({ ok: true, meta: null });
    for (const malo of ["0", "-5", "12,5", "1.2", "abc", "100001"]) expect(leerMeta(malo).ok, malo).toBe(false);
  });
  it("avance: sin meta o con cifra dudosa no hay avance", () => {
    expect(avanceDePuesto(puestos[0]!, metas)).toEqual({ meta: 120, faltan: 90, pct: 25 });
    expect(avanceDePuesto(puestos[1]!, metas)).toEqual({ meta: 40, faltan: 0, pct: 125 });
    expect(avanceDePuesto(puestos[2]!, metas)).toBeNull();
    expect(avanceDePuesto(puestos[3]!, metas)).toBeNull();
    expect(resumenMetas(puestos, metas)).toEqual({ puestos: 2, meta: 160, personas: 80, cumplidos: 1 });
  });
  it("cruza referentes y puestos sin perder a nadie", () => {
    const filas = [
      { referente_id: "a", codigo: "01-01", personas: 3 },
      { referente_id: "a", codigo: null, personas: 2 },
      { referente_id: "b", codigo: "01-01", personas: 9 },
    ];
    const refs = [{ id: "a", nombre: "Ana" }, { id: "b", nombre: "Beto" }];
    expect(referentesDePuesto("01-01", filas, refs).map((r) => [r.nombre, r.personas])).toEqual([["Beto", 9], ["Ana", 3]]);
    const a = puestosDeReferente("a", filas, puestos);
    expect([a.total, a.sinPuesto, a.lista.length]).toEqual([5, 2, 1]);
  });
});
