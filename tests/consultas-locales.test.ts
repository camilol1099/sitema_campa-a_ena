import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { personasQueQuedanSinReferente } from "@/app/(privado)/acciones";
import { pendientesRevision, revision } from "@/lib/datos";
import { personasPendientes } from "@/lib/filtros";
import { crearClienteServidor } from "@/lib/supabase/server";
import { ejecutar } from "@/lib/asistente/herramientas";
import { CATALOGOS_VACIOS } from "@/lib/catalogos";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ crearClienteServidor: vi.fn() }));

// El cliente real prepara las consultas. Todas las respuestas se generan en memoria.
function simular(responder: (url: URL) => Response) {
  const cliente = createClient("https://local.invalid", "local", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input) => responder(new URL(String(input))) },
  });
  vi.mocked(crearClienteServidor).mockResolvedValue(cliente);
  return { supabase: cliente, hojas: {}, catalogos: async () => CATALOGOS_VACIOS };
}

const id = "11111111-1111-4111-8111-111111111111";

describe("Lecturas del sistema con respuestas locales", () => {
  it("cuenta pendientes sin cargar fichas en la barra y trae solo vínculos activos al revisar", async () => {
    let detalles = 0;
    simular(({ pathname, searchParams: q }) => {
      if (pathname.endsWith("/referentes_resumen")) {
        return Response.json([{ id, tipo: "lider", nombre: "Sin líder asignado" }]);
      }
      if (pathname.endsWith("/vinculos")) return Response.json([{ persona_id: "a" }]);
      if (q.get("select") === "id") {
        return Response.json(q.has("observaciones") ? [] : [{ id: "a" }, { id: "b" }]);
      }
      detalles++;
      return Response.json([
        { id: "b", nombre: "Beatriz", vinculos: [] },
        { id: "a", nombre: "Ana", vinculos: [
          { activo: false, referente: { id: "viejo", nombre: "Anterior" } },
          { activo: true, referente: { id, nombre: "Sin líder asignado" } },
        ] },
      ]);
    });
    const indice = await pendientesRevision();
    expect(personasPendientes(indice)).toBe(2);
    expect(detalles).toBe(0);
    const datos = await revision();
    expect(detalles).toBe(1);
    expect(datos.sinLider[0]?.referentes.map((r) => r.id)).toEqual([id]);
    expect(datos.cedulaInvalida.map((p) => p.id)).toEqual(["a", "b"]);
  });

  it("bloquea el borrado si falla la consulta de otros vínculos", async () => {
    simular(({ searchParams: q }) => q.has("persona_id")
      ? Response.json({ message: "No disponible" }, { status: 400 })
      : Response.json([{ persona_id: "a" }]));
    expect(await personasQueQuedanSinReferente(id)).toBeNull();
  });

  it("el asistente separa la cantidad de personas de la suma de ejes", async () => {
    const ctx = simular(({ pathname }) => {
      if (pathname.endsWith("/personas")) return new Response(null, { headers: { "content-range": "*/7" } });
      if (pathname.endsWith("/panel_totales")) return Response.json([
        { tipo: "lider", personas: 6, referentes: 1 },
        { tipo: "aliado", personas: 4, referentes: 1 },
      ]);
      if (pathname.endsWith("/panel_calidad")) return Response.json({ sin_cedula: 2 });
      return Response.json([]);
    });
    const r = await ejecutar(ctx, "resumen_panel", {});
    expect(r.resultado).toMatchObject({ personas_unicas_registradas: 7 });
  });

  it("el asistente puede continuar después de los primeros 50 referentes", async () => {
    const ctx = simular(() => Response.json(Array.from({ length: 51 }, (_, i) => ({
      persona_id: String(i), referente: { id: String(i), nombre: "Ref " + i, tipo: "lider" },
    }))));
    const primera = await ejecutar(ctx, "problemas_por_referente", { problema: "sin_barrio" });
    const segunda = await ejecutar(ctx, "problemas_por_referente", { problema: "sin_barrio", desde: 50 });
    expect(primera.resultado).toMatchObject({ siguiente: 50, referentes_con_el_problema: 51 });
    expect(segunda.resultado).toMatchObject({ siguiente: null, desde: 50, por_referente: [expect.any(Object)] });
  });
});
