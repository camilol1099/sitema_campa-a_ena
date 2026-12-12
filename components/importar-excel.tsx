"use client";

import { useMemo, useState } from "react";
import { TarjetaImportacion, type FuenteImportacion } from "@/components/asistente";
import { Aviso, Campo, Seleccion } from "@/components/campos";
import { Boton, Vidrio } from "@/components/ui";
import { leerArchivo, MAX_FILAS, type Hoja, type Libro } from "@/lib/asistente/archivo";
import { filasCampana, proponerColumnas, type CampoCampana } from "@/lib/campana";
import { textoCelda } from "@/lib/importacion";
import { esSinLider } from "@/lib/sin-lider";

// Importar un Excel o CSV sin el asistente (no gasta créditos de IA).
// El archivo se lee en el navegador; el sistema propone qué columna es cada dato
// y la usuaria lo corrige. La vista previa y la importación son las mismas del
// asistente (lib/campana.ts): el servidor vuelve a revisar todo.

const CAMPOS: { campo: CampoCampana; etiqueta: string; ayuda?: string }[] = [
  { campo: "nombre", etiqueta: "Nombre *" },
  { campo: "apellidos", etiqueta: "Apellidos", ayuda: "Si vienen aparte, se unen al nombre." },
  { campo: "cedula", etiqueta: "Cédula" },
  { campo: "celular", etiqueta: "Celular" },
  { campo: "direccion", etiqueta: "Dirección" },
  { campo: "barrio", etiqueta: "Barrio" },
  { campo: "puesto_votacion", etiqueta: "Puesto de votación" },
  { campo: "mesa", etiqueta: "Mesa" },
  { campo: "municipio_verificacion", etiqueta: "Verificación del municipio", ayuda: "Valledupar, No vota en el municipio, No está en el censo…" },
  { campo: "lider", etiqueta: "Líder" },
  { campo: "coordinador", etiqueta: "Coordinador" },
  { campo: "observaciones", etiqueta: "Observaciones" },
];

const NINGUNA = "";

// Hoja que más se parece a una lista de personas (la que tiene columna de nombre y más columnas reconocidas).
function mejorHoja(libro: Libro): Hoja {
  const puntos = (h: Hoja) => {
    const c = proponerColumnas(h.encabezados);
    return (c.nombre ? 100 : 0) + Object.keys(c).length;
  };
  return [...libro.hojas].sort((a, b) => puntos(b) - puntos(a))[0]!;
}

function ejemplos(hoja: Hoja, columna: string | undefined): string {
  if (!columna) return "";
  const vals: string[] = [];
  for (const f of hoja.filas) {
    const t = textoCelda(f[columna]);
    if (t && t !== "-") vals.push(t.length > 28 ? t.slice(0, 28) + "…" : t);
    if (vals.length === 3) break;
  }
  return vals.join(" · ");
}

export default function ImportarExcel({ lideres }: { lideres: { id: string; nombre: string }[] }) {
  const [libro, setLibro] = useState<Libro | null>(null);
  const [hojaNombre, setHojaNombre] = useState("");
  const [columnas, setColumnas] = useState<Partial<Record<CampoCampana, string>>>({});
  const [liderFijo, setLiderFijo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [fuente, setFuente] = useState<{ clave: number; f: FuenteImportacion } | null>(null);

  const hoja = libro?.hojas.find((h) => h.nombre === hojaNombre) ?? null;
  const opcionesLider = useMemo(() => lideres.filter((l) => !esSinLider(l.nombre)), [lideres]);

  function elegirHoja(h: Hoja) {
    setError(null);
    setLiderFijo("");
    setHojaNombre(h.nombre);
    setColumnas(proponerColumnas(h.encabezados));
    setFuente(null);
  }

  async function alElegirArchivo(archivo: File | undefined) {
    if (!archivo || leyendo) return;
    setError(null);
    setFuente(null);
    setLibro(null);
    setLeyendo(true);
    try {
      const l = await leerArchivo(archivo);
      setLibro(l);
      setLiderFijo("");
      elegirHoja(mejorHoja(l));
    } catch (e) {
      setLibro(null);
      setError(e instanceof Error ? e.message : "No se pudo leer el archivo.");
    } finally {
      setLeyendo(false);
    }
  }

  function cambiarColumna(campo: CampoCampana, valor: string) {
    setError(null);
    setColumnas((c) => {
      const n = { ...c };
      if (valor) n[campo] = valor;
      else delete n[campo];
      return n;
    });
    setFuente(null);
  }

  function revisar() {
    if (!hoja || !columnas.nombre || repetidas.size || leyendo) return;
    const filas = filasCampana(hoja.filas, columnas, hoja.filaEncabezado + 1, [], liderFijo || null);
    if (!filas.length) return setError("La hoja no tiene filas con datos.");
    if (filas.length > MAX_FILAS) return setError(`La hoja tiene ${filas.length} filas; el máximo es ${MAX_FILAS}. Divídala en partes.`);
    setError(null);
    setFuente((x) => ({ clave: (x?.clave ?? 0) + 1, f: { modo: "filas", hoja: hoja.nombre, filas } }));
  }

  const conDatos = useMemo(() => hoja ? hoja.filas.filter((f) => Object.values(f).some((v) => textoCelda(v) !== "")).length : 0, [hoja]);
  const seleccionadas = Object.values(columnas);
  const repetidas = new Set(seleccionadas.filter((valor, i) => valor && seleccionadas.indexOf(valor) !== i));

  return (
    <div className="grid gap-(--gap)">
      <Vidrio fuerte className="rounded-card p-5 max-[859px]:p-4">
        <h2 className="text-[17px] font-semibold">1. Elija el archivo</h2>
        <p className="mt-1 text-[13.5px] leading-[20px] text-muted">
          Excel (.xlsx o .xls) o CSV de hasta 10 MB. El archivo se lee en su equipo. Al solicitar la vista previa se envían las filas seleccionadas para validarlas.
        </p>
        <input
          type="file"
          accept=".xlsx,.xls,.csv"
          disabled={leyendo}
          aria-label="Archivo de Excel"
          className="mt-3 block w-full text-[14px] file:mr-3 file:cursor-pointer file:rounded-[12px] file:border-0 file:bg-neu file:px-4 file:py-2 file:font-semibold file:text-ink file:shadow-neu-out"
          onClick={(e) => { e.currentTarget.value = ""; }}
          onChange={(e) => void alElegirArchivo(e.target.files?.[0])}
        />
        {libro && <p className="mt-3 break-words text-[13px] font-semibold text-brand" role="status">Archivo en uso · {libro.nombre}</p>}
        {leyendo && <p role="status" className="mt-2 text-[13px] text-muted">Leyendo el archivo…</p>}
        {libro && libro.hojas.length > 1 && (
          <div className="mt-3 max-w-[420px]">
            <Campo etiqueta="Hoja">
              <Seleccion value={hojaNombre} onChange={(e) => elegirHoja(libro.hojas.find((h) => h.nombre === e.target.value)!)}>
                {libro.hojas.map((h) => (
                  <option key={h.nombre} value={h.nombre}>
                    {h.nombre}
                  </option>
                ))}
              </Seleccion>
            </Campo>
          </div>
        )}
      </Vidrio>

      {hoja && (
        <Vidrio fuerte className="rounded-card p-5 max-[859px]:p-4">
          <h2 className="text-[17px] font-semibold">2. Revise qué columna es cada dato</h2>
          <p className="mt-1 text-[13.5px] leading-[20px] text-muted">
            Hoja «{hoja.nombre}»: {conDatos} filas con datos; los títulos de las columnas están en la fila {hoja.filaEncabezado}. El sistema
            ya eligió las columnas que reconoció; corrija las que no correspondan. Al lado se ven ejemplos del archivo.
          </p>
          <div className="mt-4 grid grid-cols-1 gap-x-5 gap-y-3.5 sm:grid-cols-2">
            {CAMPOS.map(({ campo, etiqueta, ayuda }) => (
              <Campo key={campo} etiqueta={etiqueta} error={repetidas.has(columnas[campo] ?? "") ? "Esta columna también está asignada a otro dato." : undefined} ayuda={ejemplos(hoja, columnas[campo]) || ayuda}>
                <Seleccion invalido={repetidas.has(columnas[campo] ?? "")} aria-label={etiqueta} value={columnas[campo] ?? NINGUNA} onChange={(e) => cambiarColumna(campo, e.target.value)}>
                  <option value={NINGUNA}>— No está en el archivo —</option>
                  {hoja.encabezados.map((e) => (
                    <option key={e} value={e}>
                      {e}
                    </option>
                  ))}
                </Seleccion>
              </Campo>
            ))}
          </div>

          <div className="mt-5 max-w-[520px]">
            <Campo
              etiqueta={columnas.lider ? "Líder de las filas que no traen líder" : "¿De qué líder son estas personas?"}
              ayuda={
                columnas.lider
                  ? "Las filas con líder usan el de su columna."
                  : "Por ejemplo, la lista que mandó un solo líder. Si no elige, quedan con «Sin líder asignado» para asignarlo en Revisión."
              }
            >
              <Seleccion
                aria-label="Líder para todo el archivo"
                value={liderFijo}
                onChange={(e) => {
                  setLiderFijo(e.target.value);
                  setFuente(null);
                }}
              >
                <option value="">Sin líder asignado</option>
                {opcionesLider.map((l) => (
                  <option key={l.id} value={l.nombre}>
                    {l.nombre}
                  </option>
                ))}
              </Seleccion>
            </Campo>
          </div>

          {!columnas.nombre && (
            <div className="mt-4">
              <Aviso tono="nota">Elija la columna del nombre para poder seguir.</Aviso>
            </div>
          )}
          {repetidas.size > 0 && (
            <div className="mt-4"><Aviso>Revise las columnas repetidas y elija una distinta para cada dato.</Aviso></div>
          )}
          <div className="mt-5 flex flex-wrap justify-between gap-3">
            <Boton onClick={() => { setColumnas(proponerColumnas(hoja.encabezados)); setError(null); setFuente(null); }}>Restaurar columnas sugeridas</Boton>
            <Boton variante="pri" onClick={revisar} disabled={!columnas.nombre || repetidas.size > 0 || leyendo}>
              Ver la vista previa
            </Boton>
          </div>
        </Vidrio>
      )}

      {error && <Aviso>{error}</Aviso>}

      {fuente && libro && (
        <section aria-label="Vista previa" className="max-w-[860px]">
          <h2 className="mx-1.5 mb-2 text-[17px] font-semibold">3. Vista previa: nada se guarda hasta que toque «Importar»</h2>
          <TarjetaImportacion key={fuente.clave} fuente={fuente.f} archivo={libro.nombre} libro={libro} alResumen={() => {}} alNota={() => {}} />
        </section>
      )}
    </div>
  );
}
