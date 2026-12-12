"use client";

import { useState, type ReactNode } from "react";

// En una ficha móvil se puede abrir el resumen sin perder la selección actual.
export default function ResumenEje({ compacto, children }: { compacto: boolean; children: ReactNode }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      {compacto && (
        <button type="button" aria-expanded={abierto} aria-controls="resumen-eje"
          onClick={() => setAbierto((v) => !v)}
          className="mb-3 hidden min-h-10 w-full cursor-pointer items-center justify-between rounded-ctl bg-glass px-4 text-[13px] font-semibold text-brand shadow-neu-out-sm max-[859px]:flex">
          {abierto ? "Ocultar cifras y acciones" : "Ver cifras y acciones del eje"}
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" className={abierto ? "rotate-180" : ""}>
            <path d="M3 6l5 5 5-5" />
          </svg>
        </button>
      )}
      <div id="resumen-eje" className={compacto && !abierto ? "max-[859px]:hidden" : ""}>{children}</div>
    </>
  );
}
