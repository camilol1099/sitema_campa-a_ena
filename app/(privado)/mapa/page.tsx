import type { Metadata } from "next";
import { connection } from "next/server";
import MapaCampana from "@/components/mapa/mapa-campana";
import { datosMapa } from "@/lib/datos";

export const metadata: Metadata = { title: "Mapa · Campaña Jesús Perpiñán" };

// Espera los datos de la sesión antes de mostrarse (app privada, un solo usuario).
export const instant = false;

// El asistente que ubica barrios puede tardar (búsquedas en internet): hasta 2 minutos por acción.
export const maxDuration = 120;

export default async function PaginaMapa() {
  // Datos de cada visita (dependen de la sesión): no se prerenderiza.
  await connection();
  const { puestos, comunas, barrios, porReferente, referentes } = await datosMapa();

  return (
    <main className="px-[18px] pt-[26px] pb-9 max-[859px]:px-2 max-[859px]:pt-[18px]">
      <div className="mx-1.5 mb-(--gap)">
        <h1 className="text-[30px] leading-[38px] font-bold tracking-[-.02em] max-[859px]:text-[24px] max-[859px]:leading-8">Mapa</h1>
        <p className="mt-1.5 text-[15px] leading-[23px] text-muted">
          Dónde viven y dónde votan nuestras personas: por comuna, barrio y puesto de votación. Toque cualquiera para ver quiénes son, o elija un líder para ver solo a su gente.
        </p>
      </div>
      <MapaCampana puestos={puestos} comunas={comunas} barrios={barrios} porReferente={porReferente} referentes={referentes} />
    </main>
  );
}
