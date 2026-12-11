import type { Metadata } from "next";
import { connection } from "next/server";
import ImportarExcel from "@/components/importar-excel";
import { todosLosReferentes } from "@/lib/datos";

export const metadata: Metadata = { title: "Importar Excel · Campaña Jesús Perpiñán" };

// Espera los datos de la sesión antes de mostrarse (app privada, un solo usuario).
export const instant = false;

export default async function PaginaImportar() {
  // Datos de cada visita (dependen de la sesión): no se prerenderiza.
  await connection();
  const referentes = await todosLosReferentes();
  const lideres = referentes.filter((r) => r.tipo === "lider").map((r) => ({ id: r.id, nombre: r.nombre }));

  return (
    <main className="px-[18px] pt-[26px] pb-9 max-[859px]:px-2 max-[859px]:pt-[18px]">
      <div className="mx-1.5 mb-(--gap)">
        <h1 className="text-[30px] leading-[38px] font-bold tracking-[-.02em] max-[859px]:text-[24px] max-[859px]:leading-8">Importar Excel</h1>
        <p className="mt-1.5 max-w-[72ch] text-[15px] leading-[23px] text-muted">
          Suba la lista de un líder o de la campaña, con cualquier plantilla. Antes de guardar verá qué se crea, qué se completa y qué
          tiene problemas. Nunca se borran ni se cambian datos que ya están; un lote importado se puede deshacer.
        </p>
      </div>
      <ImportarExcel lideres={lideres} />
    </main>
  );
}
