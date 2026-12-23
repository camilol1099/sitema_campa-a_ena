"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cerrarSesion } from "@/app/login/acciones";
import { EJES, SLUGS, nombreTipo, type SlugEje } from "@/lib/ejes";
import isotipo from "@/public/marca/isotipo-blanco.png";
import { filtrarReferentes } from "@/lib/filtros";
import { rutaPersona, rutaReferente } from "@/lib/rutas";
import { crearClienteNavegador } from "@/lib/supabase/client";
import type { ReferenteResumen, ResultadoBusqueda } from "@/lib/tipos";
import Asistente from "./asistente";
import { Boton, IconoBuscar, Pestanas, Vidrio } from "./ui";

function Marca() {
  return (
    <Link href="/panel" aria-label="Ir al panel de avance" className="flex flex-none items-center gap-2.5 rounded-ctl">
      <span className="flex h-10 w-10 items-center justify-center rounded-[13px] bg-grad shadow-[0_8px_16px_-8px_rgba(33,72,32,.7),inset_0_1px_0_rgba(255,255,255,.35)]">
        <Image src={isotipo} alt="" className="h-7 w-7" />
      </span>
      <span className="max-[345px]:hidden">
        <b className="block text-[14px] leading-4 font-bold tracking-[-.01em]">Jesús Perpiñán</b>
        <span className="block text-[12px] leading-4 text-muted max-[859px]:hidden">Sistema de campaña</span>
      </span>
    </Link>
  );
}

// "Panel" y luego los ejes, con su número de referentes.
function PestanasSecciones({ conteos, pendientes }: { conteos: Record<SlugEje, number>; pendientes: number }) {
  const ruta = usePathname();
  useEffect(() => {
    const enlace = document.querySelector<HTMLElement>('.secciones-app [aria-current="page"]');
    const nav = enlace?.parentElement;
    if (!nav || !enlace) return;
    const observador = new ResizeObserver(() => {
      if (nav.scrollWidth <= nav.clientWidth) return;
      const x = enlace.getBoundingClientRect().left - nav.getBoundingClientRect().left;
      nav.scrollLeft += x - (nav.clientWidth - enlace.offsetWidth) / 2;
    });
    observador.observe(nav);
    return () => observador.disconnect();
  }, [ruta]);
  return (
    <Pestanas
      etiqueta="Secciones de la campaña"
      className="secciones-app max-[859px]:order-4 max-[859px]:w-full"
      items={[
        { href: "/panel", texto: "Panel", activa: ruta === "/panel" },
        ...SLUGS.map((slug) => ({
          href: `/${slug}`,
          texto: EJES[slug].titulo,
          conteo: conteos[slug],
          activa: ruta === `/${slug}`,
        })),
        { href: "/mapa", texto: "Mapa", activa: ruta === "/mapa", prefetch: false },
        { href: "/analisis", texto: "Análisis", activa: ruta === "/analisis", prefetch: false },
        // Personas que necesitan una decisión (sin líder, cédula no válida o repetida).
        { href: "/revision", texto: "Revisión", conteo: pendientes, activa: ruta === "/revision" },
      ]}
    />
  );
}

// Resultado del buscador: una persona o un referente (líder, empresario, aliado).
type RefBusqueda = Pick<ReferenteResumen, "id" | "tipo" | "nombre" | "cedula" | "total_personas">;
type Hallazgo =
  | { clase: "persona"; p: ResultadoBusqueda; cedula: string | null }
  | { clase: "referente"; r: RefBusqueda };

const hrefDe = (h: Hallazgo) =>
  h.clase === "referente"
    ? rutaReferente(h.r.tipo, h.r.id)
    : rutaPersona(h.p.id, h.p.referente_id && h.p.referente_tipo ? { id: h.p.referente_id, tipo: h.p.referente_tipo } : null);

const MAX_REFERENTES = 5;

// Buscador global: personas y referentes, por nombre (sin tildes) o por cédula
// (completa o una parte, con o sin puntos). Atajo "/".
function Buscador({ referentes }: { referentes: RefBusqueda[] }) {
  const router = useRouter();
  const entrada = useRef<HTMLInputElement>(null);
  const [texto, setTexto] = useState("");
  const [resultados, setResultados] = useState<{ texto: string; filas: Hallazgo[]; aviso?: string } | null>(null);
  const [marcado, setMarcado] = useState(0);
  const [abierto, setAbierto] = useState(false);
  // Cierre con retraso al salir del campo (deja hacer clic en un resultado).
  // Se cancela si se vuelve a escribir o a entrar: así no oculta una búsqueda nueva.
  const cierre = useRef<ReturnType<typeof setTimeout>>(undefined);
  const abrirLista = () => {
    clearTimeout(cierre.current);
    setAbierto(true);
  };

  useEffect(() => {
    const alPresionar = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !document.querySelector("dialog[open]") && !["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) && !t.isContentEditable) {
        e.preventDefault();
        entrada.current?.focus();
      }
    };
    document.addEventListener("keydown", alPresionar);
    return () => document.removeEventListener("keydown", alPresionar);
  }, []);

  useEffect(() => {
    const t = texto.trim();
    if (t.length < 2) return;
    const control = new AbortController();
    const { signal } = control;
    const h = setTimeout(async () => {
      const filas = filtrarReferentes(referentes, t).slice(0, MAX_REFERENTES)
        .map((r): Hallazgo => ({ clase: "referente", r }));
      let aviso: string | undefined;
      try {
        const supabase = crearClienteNavegador();
        const { data, error } = await supabase.rpc("buscar_personas", { p_texto: t }).abortSignal(signal);
        if (error) throw error;
        const personas: ResultadoBusqueda[] = data ?? [];
        const cedulas = new Map<string, string | null>();
        if (personas.length && !signal.aborted) {
          const { data: c, error: errorCedulas } = await supabase.from("personas").select("id,cedula")
            .in("id", personas.map((p) => p.id)).abortSignal(signal);
          if (errorCedulas) aviso = "No se pudieron consultar las cédulas completas.";
          for (const x of c ?? []) cedulas.set(x.id, x.cedula);
        }
        for (const p of personas) filas.push({ clase: "persona", p, cedula: cedulas.get(p.id) ?? null });
      } catch {
        aviso = "No se pudieron buscar personas. Vuelva a intentarlo.";
      }
      if (!signal.aborted) {
        setResultados({ texto: t, filas, aviso });
        setMarcado(0);
      }
    }, 200);
    return () => {
      control.abort();
      clearTimeout(h);
    };
  }, [texto, referentes]);

  function abrir(h: Hallazgo) {
    setTexto("");
    setResultados(null);
    setAbierto(false);
    entrada.current?.blur();
    router.push(hrefDe(h));
  }

  const consulta = texto.trim();
  const lista = abierto && consulta.length >= 2;
  const resultado = lista && resultados?.texto === consulta ? resultados : null;
  const vigentes = resultado?.filas ?? [];
  useEffect(() => {
    if (resultado?.filas[marcado]) {
      document.getElementById(`hallazgo-${marcado}`)?.scrollIntoView({ block: "nearest" });
    }
  }, [resultado, marcado]);

  return (
    <div className="relative ml-auto w-[310px] min-w-0 max-[1600px]:w-[234px] max-[859px]:order-3 max-[859px]:ml-0 max-[859px]:w-full">
      <label className="flex h-[42px] items-center gap-2 rounded-ctl bg-neu px-3 text-muted shadow-neu-in transition focus-within:ring-2 focus-within:ring-brand-2/55">
        <IconoBuscar />
        <input
          ref={entrada}
          value={texto}
          onChange={(e) => {
            setTexto(e.target.value);
            setResultados(null);
            abrirLista();
          }}
          onFocus={abrirLista}
          onBlur={() => {
            clearTimeout(cierre.current);
            cierre.current = setTimeout(() => setAbierto(false), 150);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape") {
              setAbierto(false);
              return;
            }
            if (e.key === "ArrowDown" && !abierto) return abrirLista();
            if (!vigentes.length) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setMarcado((m) => Math.min(m + 1, vigentes.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setMarcado((m) => Math.max(m - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              abrir(vigentes[marcado]!);
            }
          }}
          placeholder="Nombre o cédula"
          aria-label="Buscar personas o líderes por nombre o cédula"
          role="combobox"
          aria-expanded={lista}
          autoComplete="off"
          aria-autocomplete="list"
          aria-activedescendant={vigentes[marcado] ? `hallazgo-${marcado}` : undefined}
          aria-controls={lista ? "resultados-busqueda" : undefined}
          className="min-w-0 flex-1 bg-transparent text-ink outline-none"
        />
        <kbd className="rounded-md bg-white px-1.5 text-[12px] text-muted shadow-neu-out-sm">/</kbd>
      </label>
      {lista && (
        <ul
          id="resultados-busqueda"
          role="listbox"
          className="aparecer absolute right-0 left-0 z-20 mt-2 max-h-[min(24rem,55dvh)] overflow-auto overscroll-contain sm:min-w-[350px] rounded-card border border-glass-line bg-glass-strong p-1.5 shadow-vidrio backdrop-vidrio"
        >
          {(!resultado || resultado.aviso || !vigentes.length) && (
            <li role="presentation" className="px-3 py-2 text-muted">
              <span role="status">{!resultado ? "Buscando…" : resultado.aviso ?? "No se encontró a nadie."}</span>
            </li>
          )}
          {vigentes.map((h, i) => (
            <li key={h.clase === "referente" ? `r-${h.r.id}` : h.p.id} id={`hallazgo-${i}`} role="option" aria-selected={i === marcado}>
              <button
                type="button"
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => abrir(h)}
                onMouseEnter={() => setMarcado(i)}
                className={`w-full cursor-pointer rounded-[12px] px-3 py-2 text-left transition ${i === marcado ? "bg-white shadow-neu-out-sm" : ""}`}
              >
                {h.clase === "referente" ? (
                  <>
                    <div className="flex items-center gap-2">
                      <span className="truncate font-semibold">{h.r.nombre}</span>
                      <span className="flex-none rounded-full bg-brand-2/16 px-2 text-[12px] leading-[18px] font-medium text-brand">
                        {nombreTipo(h.r.tipo)}
                      </span>
                    </div>
                    <div className="num truncate text-[13px] text-muted">
                      {h.r.cedula ? `C.C. ${h.r.cedula}` : "Sin cédula"} · {h.r.total_personas} personas
                    </div>
                  </>
                ) : (
                  <>
                    <div className="truncate font-semibold">{h.p.nombre}</div>
                    <div className="num truncate text-[13px] text-muted">
                      {h.cedula ? `C.C. ${h.cedula}` : h.p.cedula_final ? `C.C. …${h.p.cedula_final}` : resultado?.aviso ? "Cédula no disponible" : "Sin cédula"}
                      {h.p.referente_tipo ? ` · ${nombreTipo(h.p.referente_tipo)}: ${h.p.referente_nombre}` : " · Sin referente"}
                    </div>
                  </>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const ARCHIVOS_COPIA = [
  { tabla: "personas", nombre: "Personas" },
  { tabla: "referentes", nombre: "Referentes" },
  { tabla: "vinculos", nombre: "Vínculos" },
] as const;

/** Copia de seguridad: descarga cada tabla en CSV (app/api/exportar). */
function CopiaSeguridad() {
  const [bajando, setBajando] = useState("");
  const [fallo, setFallo] = useState("");
  const [aviso, setAviso] = useState("");

  async function descargar(archivos: readonly (typeof ARCHIVOS_COPIA)[number][]) {
    setFallo("");
    setAviso("");
    const fallidos: string[] = [];
    try {
      for (const [i, { tabla, nombre }] of archivos.entries()) {
        setBajando(`${nombre} · ${i + 1} de ${archivos.length}`);
        try {
          const respuesta = await fetch(`/api/exportar?tabla=${tabla}`, { cache: "no-store" });
          if (respuesta.status === 401 || respuesta.status === 403) {
            setFallo(respuesta.status === 401 ? "Su sesión venció. Inicie sesión de nuevo." : "Su cuenta no tiene permiso para descargar copias.");
            return;
          }
          if (!respuesta.ok || !respuesta.headers.get("content-type")?.startsWith("text/csv")) {
            fallidos.push(nombre);
            continue;
          }
          const archivo = await respuesta.blob();
          if (!archivo.size) {
            fallidos.push(nombre);
            continue;
          }
          const a = document.createElement("a");
          a.href = URL.createObjectURL(archivo);
          a.download = respuesta.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] ?? `copia-${tabla}.csv`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        } catch {
          fallidos.push(nombre);
        }
      }
      if (fallidos.length) setFallo(`No se pudo descargar ${fallidos.join(", ")}. Intente de nuevo por separado.`);
      else if (archivos.length > 1) setAviso("Compruebe las tres descargas. Si falta alguna, use el botón de esa tabla.");
    } finally {
      setBajando("");
    }
  }

  return (
    <div className="my-1.5 border-y border-linea px-2 py-2">
      <p className="text-[13px] font-semibold text-ink">Copia de seguridad</p>
      <p className="text-[12px] text-muted">Archivos CSV que abren en Excel.</p>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[13px]">
        {ARCHIVOS_COPIA.map((archivo) => (
          <button type="button" key={archivo.tabla} onClick={() => void descargar([archivo])} disabled={!!bajando}
            className="cursor-pointer font-medium text-brand underline-offset-2 hover:underline disabled:opacity-60">
            {archivo.nombre}
          </button>
        ))}
      </div>
      <Boton type="button" tam="sm" className="mt-2 w-full" onClick={() => void descargar(ARCHIVOS_COPIA)} disabled={!!bajando}>
        {bajando || "Descargar las 3"}
      </Boton>
      {fallo && <p role="alert" className="mt-2 text-[12px] text-warn-ink">{fallo}</p>}
      {aviso && <p role="status" className="mt-2 text-[12px] text-muted">{aviso}</p>}
    </div>
  );
}

function MenuUsuario({ correo }: { correo: string }) {
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => {
      if (!caja.current?.contains(e.target as Node)) setAbierto(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAbierto(false);
        boton.current?.focus();
      }
    };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fuera);
      document.removeEventListener("keydown", esc);
    };
  }, [abierto]);

  return (
    <div ref={caja} className="relative flex-none max-[859px]:order-2">
      <button
        type="button"
        onClick={() => setAbierto((a) => !a)}
        aria-expanded={abierto}
        ref={boton}
        aria-label="Menú de la cuenta"
        className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-ctl bg-neu text-[12px] font-bold text-brand shadow-neu-out-sm transition active:shadow-neu-in"
      >
        {correo.slice(0, 2).toUpperCase()}
      </button>
      {abierto && (
        <div className="aparecer absolute right-0 z-30 mt-2 max-h-[calc(100dvh-88px)] w-64 overflow-auto rounded-card border border-glass-line bg-glass-strong p-2.5 shadow-vidrio backdrop-vidrio">
          <p className="truncate px-2 py-1 text-[13px] text-muted">{correo}</p>
          <CopiaSeguridad />
          <form action={cerrarSesion}>
            <Boton type="submit" tam="sm" className="mt-1 w-full">
              Cerrar sesión
            </Boton>
          </form>
        </div>
      )}
    </div>
  );
}

export default function BarraSuperior({
  conteos,
  pendientes,
  referentes,
  correo,
  nombre,
}: {
  conteos: Record<SlugEje, number>;
  /** Personas pendientes en el panel de Revisión. */
  pendientes: number;
  /** Para buscar referentes por nombre o cédula (la misma lista de la página). */
  referentes: RefBusqueda[];
  correo: string;
  /** Nombre de la cuenta (metadatos de Supabase), para el saludo del asistente. */
  nombre: string;
}) {
  return (
    <div className="franja-barra sticky top-0 z-10 px-[18px] pt-3 max-[859px]:px-2 max-[859px]:pt-2">
      <Vidrio
        como="header"
        barra
        className="cabecera-app flex h-[66px] items-center gap-[14px] rounded-[22px] pr-3 pl-4 max-[859px]:h-auto max-[859px]:flex-wrap max-[859px]:gap-2.5 max-[859px]:p-2.5"
      >
        <Marca />
        <PestanasSecciones conteos={conteos} pendientes={pendientes} />
        <Buscador referentes={referentes} />
        <Asistente nombre={nombre} />
        <MenuUsuario correo={correo} />
      </Vidrio>
    </div>
  );
}
