import { describe, expect, it } from 'vitest'
import {
  ESCALA,
  RURAL,
  agruparPuestos,
  colorPorCantidad,
  comunaDe,
  personasPorComuna,
  puntoEnComuna,
  radioPorCantidad,
  vivenPorComuna,
  type PuestoBD,
} from '@/lib/mapa'

const p = (nombre: string, personas: number, extra: Partial<PuestoBD> = {}): PuestoBD => ({
  nombre, personas, lat: null, lon: null, direccion: null, comuna: null, fuente: null, confirmada: false, ...extra,
})

describe('agruparPuestos', () => {
  it('une los nombres que solo cambian en mayúsculas o tildes y suma sus personas', () => {
    const [g, ...resto] = agruparPuestos([
      p('COL SANTO DOMINGO', 27, { lat: 10.47, lon: -73.25, comuna: 'Comuna 1', fuente: 'osm' }),
      p('Col Santo Domingo', 1),
    ])
    expect(resto).toHaveLength(0)
    expect(g).toMatchObject({ nombre: 'COL SANTO DOMINGO', personas: 28, lat: 10.47, comuna: 'Comuna 1' })
    expect(g!.nombres).toEqual(['COL SANTO DOMINGO', 'Col Santo Domingo'])
  })

  it('muestra el nombre más usado y toma la ubicación de cualquiera de los dos', () => {
    const [g] = agruparPuestos([p('Ie Eduardo Suarez', 1, { lat: 1, lon: 2 }), p('IE EDUARDO SUAREZ', 19)])
    expect(g).toMatchObject({ nombre: 'IE EDUARDO SUAREZ', personas: 20, lat: 1, lon: 2 })
  })

  it('prefiere la ubicación confirmada', () => {
    const [g] = agruparPuestos([
      p('A', 5, { lat: 1, lon: 1, fuente: 'osm' }),
      p('a', 3, { lat: 9, lon: 9, fuente: 'manual', confirmada: true }),
    ])
    expect(g).toMatchObject({ lat: 9, confirmada: true, fuente: 'manual' })
  })

  it('omite puestos sin personas y ordena de más a menos', () => {
    const r = agruparPuestos([p('B', 2), p('Vacío', 0), p('A', 9)])
    expect(r.map((x) => x.nombre)).toEqual(['A', 'B'])
  })
})

describe('personasPorComuna', () => {
  it('cuenta por comuna, separa la zona rural y los puestos sin ubicar', () => {
    const puestos = agruparPuestos([
      p('Uno', 10, { lat: 1, lon: 1, comuna: 'Comuna 1' }),
      p('Dos', 5, { lat: 1, lon: 1, comuna: 'Comuna 1' }),
      p('Pueblo', 3, { lat: 2, lon: 2 }),
      p('Sin ubicar', 7),
    ])
    const r = personasPorComuna(puestos, ['Comuna 1', 'Comuna 2'])
    expect(r.lista).toEqual([
      { nombre: 'Comuna 1', personas: 15 },
      { nombre: RURAL, personas: 3 },
      { nombre: 'Comuna 2', personas: 0 },
    ])
    expect(r.sinUbicar).toBe(7)
  })
})

describe('colores y tamaños', () => {
  it('sin personas usa el color más claro; el máximo, el más oscuro', () => {
    expect(colorPorCantidad(0, 100)).toBe(ESCALA[0])
    expect(colorPorCantidad(100, 100)).toBe(ESCALA[ESCALA.length - 1])
    expect(colorPorCantidad(1, 100)).toBe(ESCALA[1])
  })
  it('el radio crece con las personas, entre el mínimo y el tope', () => {
    expect(radioPorCantidad(0, 80)).toBe(7)
    expect(radioPorCantidad(80, 80)).toBe(28)
    expect(radioPorCantidad(20, 80)).toBeGreaterThan(7)
  })
})

describe('puntoEnComuna', () => {
  const cuadro: GeoJSON.Polygon = { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]] }
  it('dentro, fuera y en el hueco', () => {
    expect(puntoEnComuna(2, 2, cuadro)).toBe(true)
    expect(puntoEnComuna(12, 2, cuadro)).toBe(false)
    expect(puntoEnComuna(5, 5, cuadro)).toBe(false)
  })
  it('comunaDe devuelve el nombre o null si está fuera (zona rural)', () => {
    const comunas = [{ nombre: 'Comuna 1', geometria: cuadro }]
    expect(comunaDe(2, 2, comunas)).toBe('Comuna 1')
    expect(comunaDe(20, 20, comunas)).toBeNull()
  })
})

describe('vivenPorComuna', () => {
  const b = (nombre: string, personas: number, extra: Partial<import('@/lib/mapa').BarrioBD> = {}) => ({
    nombre, nombres: [nombre], personas, lat: null, lon: null, comuna: null, fuente: null, confirmada: false, nota: null, ...extra,
  }) as import('@/lib/mapa').BarrioBD
  it('cuenta por la comuna del barrio aunque no tenga punto; rural si tiene punto sin comuna; el resto sin ubicar', () => {
    const r = vivenPorComuna(
      [
        b('Dangond', 30, { comuna: 'Comuna 4' }),
        b('Panamá', 31, { comuna: 'Comuna 4', lat: 1, lon: 1 }),
        b('Camperucho', 35, { lat: 10.08, lon: -73.7 }),
        b('Sin datos', 9),
        b('Vacío', 0, { comuna: 'Comuna 1' }),
      ],
      ['Comuna 1', 'Comuna 4'],
    )
    expect(r.lista).toEqual([
      { nombre: 'Comuna 4', personas: 61 },
      { nombre: RURAL, personas: 35 },
      { nombre: 'Comuna 1', personas: 0 },
    ])
    expect(r.sinUbicar).toBe(9)
  })
})
