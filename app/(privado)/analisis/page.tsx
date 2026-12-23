import type { Metadata } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import AvanceReferente from "@/components/analisis/avance-referente";
import ListasConcejo from "@/components/analisis/listas-concejo";
import TablaPuestos from "@/components/analisis/tabla-puestos";
import { Vacio, Vidrio } from "@/components/ui";
import { datosAnalisis } from "@/lib/datos";
import { CANDIDATO, LISTA, faltanParaOtraCurul, marcarDudosos, porComuna, posicionEnLista } from "@/lib/electoral";
import { fmt } from "@/lib/formato";

export const metadata: Metadata = { title: "Análisis electoral · Campaña Jesús Perpiñán" };
export const instant = false;

export default async function PaginaAnalisis() {
  await connection();
  const { puestos: crudos, listas, candidatos, sinPuesto, metas, porReferente, referentes } = await datosAnalisis();
  const puestos = marcarDudosos(crudos, sinPuesto);
  const detalle = { puestos, metas, porReferente, referentes };
  const posicion = posicionEnLista(candidatos, CANDIDATO);
  const faltan = faltanParaOtraCurul(listas.filter((l) => l.anio === 2023), LISTA);
  const personas = puestos.reduce((s, p) => s + p.personas, 0);
  const comunas = porComuna(puestos);
  const sinAsignar = sinPuesto.reduce((s, p) => s + p.personas, 0);

  return (
    <main className="px-[18px] pt-[26px] pb-9 max-[859px]:px-2 max-[859px]:pt-[18px]">
      <div className="mx-1.5 mb-(--gap)">
        <h1 className="text-[30px] leading-[38px] font-bold tracking-[-.02em] max-[859px]:text-[24px] max-[859px]:leading-8">
          Análisis electoral
        </h1>
        <p className="mt-1.5 max-w-[75ch] text-[15px] leading-[23px] text-muted">
          Los votos de Jesús Perpiñán al Concejo en 2023, puesto por puesto, frente a la gente que la campaña tiene registrada hoy.
          Uso interno: no compartir estos resultados.
        </p>
      </div>

      {puestos.length === 0 || !posicion ? (
        <Vidrio fuerte className="rounded-pane"><Vacio>Todavía no se han cargado los resultados electorales.</Vacio></Vidrio>
      ) : (
        <>
          <section aria-label="Resumen" className="mb-(--gap) grid grid-cols-4 gap-(--gap) max-[1100px]:grid-cols-2 max-[859px]:gap-3 max-[420px]:grid-cols-1">
            <Cifra n={posicion.votos} titulo="Votos en 2023">Quedó de n.º {posicion.posicion} en la lista «Unidos por Valledupar».</Cifra>
            <Cifra n={posicion.detrasDelPrimero} titulo="Votos detrás del primero de la lista">La lista ganó una sola curul y fue para el más votado.</Cifra>
            {faltan !== null && <Cifra n={faltan} titulo="Votos que le faltaron a la lista para otra curul">Si las demás listas sacaban lo mismo.</Cifra>}
            <Cifra n={personas} titulo="Personas registradas con puesto">Están registradas; no son votos seguros.{sinAsignar > 0 && ` Faltan ${fmt(sinAsignar)} por asignar a un puesto.`}</Cifra>
          </section>

          {sinAsignar > 0 && (
            <p className="mx-1.5 mb-4 rounded-ctl bg-note px-4 py-3 text-[13px] text-note-ink">
              {fmt(sinAsignar)} personas no están sumadas aquí porque no se sabe a qué puesto oficial corresponde el suyo:{" "}
              {sinPuesto.map((p) => `${p.nombre} (${fmt(p.personas)})`).join(", ")}.
            </p>
          )}

          <div className="mb-(--gap) grid grid-cols-2 items-start gap-(--gap) max-[1000px]:grid-cols-1">
            <Caja titulo="Por comuna" sub="Según el puesto donde se vota.">
              <div className="overflow-x-auto">
                <table className="num w-full text-[13px]">
                  <thead>
                    <tr className="text-left text-[12px] text-muted">
                      <th className="py-2 pr-2 font-semibold">Comuna</th>
                      <th className="px-2 py-2 text-right font-semibold">Votos 2023</th>
                      <th className="px-2 py-2 text-right font-semibold">De cada 100</th>
                      <th className="py-2 pl-2 text-right font-semibold">Personas hoy</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comunas.map((c) => (
                      <tr key={c.comuna} className="border-t border-linea">
                        <th scope="row" className="py-2.5 pr-2 text-left font-semibold">{c.comuna}</th>
                        <td className="px-2 py-2.5 text-right">{fmt(c.candidato)}</td>
                        <td className="px-2 py-2.5 text-right">{c.validos ? ((100 * c.candidato) / c.validos).toLocaleString("es-CO", { maximumFractionDigits: 1 }) : "—"}</td>
                        <td className="py-2.5 pl-2 text-right font-semibold">{fmt(c.personas)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-[12.5px] text-muted">«De cada 100»: cuántos de cada 100 votos válidos fueron para Jesús Perpiñán.</p>
            </Caja>
            <Caja titulo="Listas al Concejo" sub="Votos de cada lista en toda la ciudad.">
              <ListasConcejo listas={listas} />
            </Caja>
          </div>

          <Caja titulo="Puesto por puesto" sub="La gente registrada hoy, frente a los votos de 2023 y a la meta de cada puesto.">
            <TablaPuestos {...detalle} />
          </Caja>
          <div className="h-(--gap)" />
          <Caja titulo="Avance por líder" sub="En qué puestos vota la gente de cada líder y cuánto falta ahí para la meta.">
            <AvanceReferente {...detalle} />
          </Caja>
          <p className="mx-1.5 mt-4 text-[12.5px] text-muted">
            Fuente: Registraduría Nacional, votación mesa a mesa de 2019 y 2023. Jesús Perpiñán no aparece como candidato al Concejo en 2019.
          </p>
        </>
      )}
    </main>
  );
}

function Cifra({ n, titulo, children }: { n: number; titulo: string; children: ReactNode }) {
  return (
    <Vidrio className="rounded-pane px-[22px] py-5">
      <h2 className="text-[13px] leading-[18px] font-bold">{titulo}</h2>
      <b className="num mt-2 block text-[36px] leading-[44px] font-extrabold tracking-[-.03em] text-brand">{fmt(n)}</b>
      <p className="mt-1 text-[12.5px] leading-[18px] text-muted">{children}</p>
    </Vidrio>
  );
}

function Caja({ titulo, sub, children }: { titulo: string; sub: string; children: ReactNode }) {
  return (
    <Vidrio como="section" fuerte aria-label={titulo} className="rounded-pane px-[22px] py-5 max-[859px]:px-4">
      <h2 className="text-[17px] font-bold">{titulo}</h2>
      <p className="mb-3 text-[13px] text-muted">{sub}</p>
      {children}
    </Vidrio>
  );
}
