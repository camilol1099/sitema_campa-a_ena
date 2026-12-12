import Link from "next/link";
import PersonasVinculadas from "./personas-vinculadas";
import { EJES, nombreTipo, type SlugEje } from "@/lib/ejes";
import { coordinadoresDistintos, datosFichaReferente } from "@/lib/fichas";
import type { PersonaDeReferente, ReferenteFicha, ReferenteResumen } from "@/lib/tipos";
import { BotonEditarReferente, BotonEliminarReferente, BotonVincularPersona } from "./botones-acciones";
import { Avatar, Guion, IconoVolver, Vacio, claseBoton } from "./ui";

export default function PanelReferente({
  eje,
  referente: r,
  personas,
  personaSel,
  referentes,
}: {
  eje: SlugEje;
  referente: ReferenteFicha | null;
  personas: PersonaDeReferente[];
  personaSel: string | null;
  referentes: ReferenteResumen[];
}) {
  if (!r) {
    return (
      <div className="panel-cuerpo">
        <Vacio>Elija un referente para ver sus personas.</Vacio>
      </div>
    );
  }

  const n = personas.length;
  const coordinadores = coordinadoresDistintos(personas);
  // Datos según el eje. Nunca dirección ni teléfono.
  const datos = datosFichaReferente(r, coordinadores);

  return (
    <div className="panel-cuerpo aparecer">
      <Link href={`/${eje}`} className={`${claseBoton("sec", "sm")} solo-movil mx-3 mt-3`}>
        <IconoVolver /> Volver a {EJES[eje].varios}
      </Link>

      {/* Ficha corta: tarjeta blanca en relieve */}
      <div className="m-3 rounded-[20px] bg-white/70 p-[18px] shadow-neu-out-sm">
        <div className="flex items-center gap-3.5">
          <Avatar id={r.id} nombre={r.nombre} tamano={54} />
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-[19px] leading-[26px] font-bold tracking-[-.01em]">{r.nombre}</h2>
            <p className="text-muted">
              {nombreTipo(r.tipo)}
              {r.tipo !== "lider" && r.barrio ? `, ${r.barrio}` : ""}
            </p>
          </div>
          <BotonEditarReferente id={r.id} tipo={r.tipo} />
        </div>

        <dl className="mt-4 grid grid-cols-3 gap-2.5 max-[859px]:grid-cols-2">
          {datos.map(([k, v]) => (
            <div key={k} className="min-w-0 rounded-ctl bg-neu px-3 py-2.5 shadow-neu-in">
              <dt className="text-[12px] text-muted">{k}</dt>
              <dd className="break-words font-semibold" title={k === "Coordinadores" ? coordinadores.join(", ") : undefined}>
                {v ?? <Guion />}
              </dd>
            </div>
          ))}
        </dl>

        <div className="mt-4 flex justify-between text-[13px]">
          <span>Personas vinculadas</span>
          <b className="num font-bold">{n}</b>
        </div>
        <div className="mt-2 flex justify-end">
          <BotonEliminarReferente id={r.id} nombre={r.nombre} tipo={r.tipo} />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2.5 px-[18px] py-2">
        <h3 className="text-[15px] font-bold">Sus personas</h3>
        <BotonVincularPersona referenteId={r.id} referenteNombre={r.nombre} referentes={referentes} />
      </div>

      {n === 0 ? (
        <Vacio>Aún no tiene personas vinculadas.</Vacio>
      ) : (
        <PersonasVinculadas personas={personas} referente={{ id: r.id, tipo: r.tipo }} personaSel={personaSel} />
      )}
    </div>
  );
}
