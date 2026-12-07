"""Busca personas que podrían estar repetidas en la base. SOLO LEE: no cambia nada.

Uso (desde la raíz del proyecto):
    python scripts/buscar_repetidos.py

Criterios (la cédula no sirve aquí: la base ya no deja repetirla):
  A. Mismo celular y nombre compatible (todas las palabras del nombre más corto aparecen,
     con una letra de diferencia como máximo, en el otro).          → muy probable
  B. Mismo celular y la mitad o más del nombre coincide.             → probable
  C. Mismo nombre (2 palabras o más), distinto o sin celular, y al menos uno sin cédula. → revisar
  D. Persona que coincide con un líder (celular o nombre completo).  → revisar
  Informativo: celulares compartidos por personas de nombres distintos (familias o el
  celular del líder), y homónimos con cédulas distintas (personas distintas).

Escribe data/posibles_repetidos.md (datos personales: fuera de git), con enlaces a cada ficha.
"""

from __future__ import annotations

import collections
import difflib
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import importar_excel as imp  # noqa: E402
import verificar_contra_excel as ver  # noqa: E402

SITIO = "https://sistema-campana.vercel.app"
SIN_LIDER = "Sin líder asignado"
SLUG = {"lider": "lideres", "empresario": "empresarios", "aliado": "aliados"}
CAMPOS = ("cedula", "celular", "direccion", "barrio", "puesto_votacion", "mesa", "municipio_verificacion")


def tel(t):
    d = re.sub(r"\D", "", t or "")
    return d[-10:] if len(d) >= 7 else ""


def palabras(nombre):
    return [p for p in re.split(r"[^a-zñ]+", imp.clave(nombre)) if len(p) >= 3]


def parecida(a, b):
    return a == b or (min(len(a), len(b)) >= 4 and difflib.SequenceMatcher(None, a, b).ratio() >= 0.8)


def cobertura(n1, n2):
    """Qué parte de las palabras del nombre más corto está en el otro."""
    p1, p2 = palabras(n1), palabras(n2)
    if not p1 or not p2:
        return 0.0
    corto, largo = (p1, p2) if len(p1) <= len(p2) else (p2, p1)
    return sum(any(parecida(x, y) for y in largo) for x in corto) / len(corto)


def main():
    url, cab = ver.sesion()
    refs = {r["id"]: r for r in ver.todo(url, cab, "referentes", "id,tipo,nombre,cedula,celular")}
    pers = ver.todo(url, cab, "personas", "id,nombre,excel_numero," + ",".join(CAMPOS))
    vincs = ver.todo(url, cab, "vinculos", "persona_id,referente_id,activo")
    imp.pedir("POST", f"{url}/auth/v1/logout", cabeceras=cab)

    lideres = collections.defaultdict(list)
    for v in vincs:
        if v["activo"] and v["referente_id"] in refs:
            lideres[v["persona_id"]].append(refs[v["referente_id"]])

    def enlace(p):
        r = (lideres[p["id"]] or [None])[0]
        q = f"?referente={r['id']}&persona={p['id']}" if r else f"?persona={p['id']}"
        return f"[{p['nombre']}]({SITIO}/{SLUG[r['tipo']] if r else 'lideres'}{q})"

    def datos(p):
        n = sum(1 for c in CAMPOS if p.get(c))
        ced = f"cédula …{p['cedula'][-4:]}" if p["cedula"] else "sin cédula"
        return f"{ced}, {n}/{len(CAMPOS)} datos"

    def lid(p):
        return " + ".join(r["nombre"] for r in lideres[p["id"]]) or "sin vínculo"

    def fila(a, b, motivo):
        # Se sugiere conservar el que tiene cédula y más datos.
        ka = (bool(a["cedula"]), sum(1 for c in CAMPOS if a.get(c)))
        kb = (bool(b["cedula"]), sum(1 for c in CAMPOS if b.get(c)))
        queda = a if ka >= kb else b
        mismo_lider = {r["id"] for r in lideres[a["id"]]} & {r["id"] for r in lideres[b["id"]]}
        return (f"| {enlace(a)} ({datos(a)}) — {lid(a)} | {enlace(b)} ({datos(b)}) — {lid(b)} | {motivo} | "
                f"{'mismo' if mismo_lider else 'distinto'} | {queda['nombre']} |")

    vistos, grupos = set(), {k: [] for k in ("A", "B", "C", "D1", "D2")}
    compartidos = []
    homonimos = []

    # A y B: mismo celular
    por_tel = collections.defaultdict(list)
    for p in pers:
        if tel(p["celular"]):
            por_tel[tel(p["celular"])].append(p)
    for t, ps in por_tel.items():
        if len(ps) < 2:
            continue
        sin_par = set(p["id"] for p in ps)
        for i, a in enumerate(ps):
            for b in ps[i + 1:]:
                if a["cedula"] and b["cedula"]:
                    continue  # dos cédulas distintas: dos personas (p. ej. familia)
                c = cobertura(a["nombre"], b["nombre"])
                if c >= 0.5:
                    grupos["A" if c == 1 else "B"].append(fila(a, b, f"mismo celular, nombre {c:.0%}"))
                    vistos.add(frozenset((a["id"], b["id"])))
                    sin_par -= {a["id"], b["id"]}
        if len(sin_par) >= 2:
            compartidos.append((t, [p for p in ps if p["id"] in sin_par]))

    # C: mismo nombre (2+ palabras)
    por_nombre = collections.defaultdict(list)
    for p in pers:
        if len(palabras(p["nombre"])) >= 2:
            por_nombre[" ".join(sorted(palabras(p["nombre"])))].append(p)
    for ps in por_nombre.values():
        for i, a in enumerate(ps):
            for b in ps[i + 1:]:
                if frozenset((a["id"], b["id"])) in vistos:
                    continue
                if a["cedula"] and b["cedula"]:
                    homonimos.append((a, b))
                    continue
                grupos["C"].append(fila(a, b, "mismo nombre"))

    # D: persona que coincide con un líder. Más estricto: todas las palabras del nombre del
    # líder (sin palabras de grupo) están en el de la persona, iguales o con una letra de
    # diferencia si la palabra es larga. "PINO" no coincide con "Pinto" ni "Ospino".
    GRUPO = {"familia", "amigos", "del", "los", "las", "lab", "iglesia", "cvp", "grupo"}

    def igual_estricta(a, b):
        return a == b or (min(len(a), len(b)) >= 6 and difflib.SequenceMatcher(None, a, b).ratio() >= 0.9)

    def contiene_lider(nombre_p, nombre_r):
        pr = [w for w in palabras(nombre_r) if w not in GRUPO]
        pp = palabras(nombre_p)
        return len(pr) >= 2 and all(any(igual_estricta(w, x) for x in pp) for w in pr)

    for p in pers:
        for r in refs.values():
            if r["nombre"] == SIN_LIDER:
                continue
            motivo = []
            if tel(p["celular"]) and tel(p["celular"]) == tel(r["celular"]):
                motivo.append("mismo celular")
            if contiene_lider(p["nombre"], r["nombre"]):
                motivo.append("nombre del líder")
            if not motivo or motivo == ["mismo celular"] and cobertura(p["nombre"], r["nombre"]) < 0.5:
                continue
            propia = r["id"] in {x["id"] for x in lideres[p["id"]]}
            donde = "**en su propia lista**" if propia else f"en la lista de {lid(p)}"
            grupos["D1" if propia else "D2"].append(
                f"| {enlace(p)} ({datos(p)}) | líder **{r['nombre']}** (cédula {'sí' if r['cedula'] else 'no'}) | {', '.join(motivo)} | {donde} |")

    titulos = {
        "A": "A. Muy probable: mismo celular y nombre compatible",
        "B": "B. Probable: mismo celular y nombre parecido",
        "C": "C. Revisar: mismo nombre (al menos uno sin cédula)",
        "D1": "D1. Probablemente es el propio líder, registrado como persona en su lista",
        "D2": "D2. Persona con el nombre de un líder, en la lista de otro",
    }
    out = ["# Posibles personas repetidas", "",
           f"Revisadas {len(pers)} personas y {len(refs)} referentes. No se cambió nada.", "",
           "Columna «Conservar»: el registro con cédula y más datos. Los nombres abren la ficha en el sistema.", "",
           "| Grupo | Casos |", "|---|---|"]
    out += [f"| {titulos[k]} | {len(v)} |" for k, v in grupos.items()]
    out += [f"| Celulares compartidos por personas distintas (informativo) | {len(compartidos)} |",
            f"| Homónimos con cédulas distintas (personas distintas, informativo) | {len(homonimos)} |", ""]
    for k, v in grupos.items():
        out += [f"## {titulos[k]} ({len(v)})", ""]
        if not v:
            out += ["Ninguno.", ""]
            continue
        if k.startswith("D"):
            out += ["| Persona | Líder | Motivo | Dónde está |", "|---|---|---|---|", *v, ""]
        else:
            out += ["| Registro 1 | Registro 2 | Motivo | Líder | Conservar |", "|---|---|---|---|---|", *v, ""]
    out += [f"## Celulares compartidos por personas de nombres distintos ({len(compartidos)})", "",
            "Suelen ser familias o el celular del líder; no son repetidos, pero conviene saberlo.", ""]
    for t, ps in sorted(compartidos, key=lambda x: -len(x[1])):
        out.append(f"- …{t[-4:]} ({len(ps)}): " + "; ".join(f"{enlace(p)} ({lid(p)})" for p in ps))
    out += ["", f"## Homónimos con cédulas distintas ({len(homonimos)})", "",
            "Mismo nombre pero cada uno con su cédula: son personas distintas.", ""]
    out += [f"- {enlace(a)} ({lid(a)}) / {enlace(b)} ({lid(b)})" for a, b in homonimos]

    destino = imp.RAIZ / "data" / "posibles_repetidos.md"
    destino.write_text("\n".join(out), encoding="utf-8")
    print("\n".join(out[: out.index("| Grupo | Casos |") + 8]))
    print(f"\nInforme: {destino}")


if __name__ == "__main__":
    main()
