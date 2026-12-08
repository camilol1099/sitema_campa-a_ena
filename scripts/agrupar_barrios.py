"""Propone qué nombres de barrio son el mismo barrio escrito de otra forma. SOLO LEE.

Uso (desde la raíz del proyecto):
    python scripts/agrupar_barrios.py

Dos niveles:
  - seguro: solo cambian mayúsculas, tildes, espacios o puntuación ("Panamá" / "PANAMA" / "Panamà").
  - probable: además cambian palabras de tipo ("Urb.", "Barrio", "Conjunto"), artículos ("Los Fundadores" /
    "Fundadores"), números escritos ("Primero de mayo" / "1 de mayo"), datos de la casa ("... manzana a casa 24")
    o una letra de diferencia en nombres largos ("villla corelca"). Estos se aprueban uno por uno.
No junta nombres con una palabra distinta que cambie el sitio ("Esperanza norte", "Nueva esperanza",
"Primavera 2", "Sabanas del valle"): esos quedan separados.

Escribe data/grupos_barrios.json (para aplicar lo aprobado) y data/grupos_barrios.md (para revisar).
"""

from __future__ import annotations

import collections
import difflib
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import importar_excel as imp  # noqa: E402
import verificar_contra_excel as ver  # noqa: E402

TIPO = r"^(barrio|urbanizacion|urbanizaci on|urb|u|conjunto cerrado|conjunto c|conjunto|conj|ciudadela|cuidadela)\b\.?\s*"
ARTICULOS = {"el", "la", "los", "las", "del", "de"}
NUMEROS = {"primero": "1", "uno": "1", "dos": "2", "tres": "3", "cuatro": "4", "cinco": "5", "siete": "7", "nueve": "9",
           "doce": "12", "veinte": "20", "iv": "4", "iii": "3", "ii": "2", "i": "1"}


def distancia(a, b):
    """Letras que hay que cambiar, agregar o quitar para pasar de a a b (Levenshtein)."""
    fila = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        prev, fila[0] = fila[0], i
        for j, cb in enumerate(b, 1):
            prev, fila[j] = fila[j], min(fila[j] + 1, fila[j - 1] + 1, prev + (ca != cb))
    return fila[-1]


def seguro(n):
    """Solo mayúsculas, tildes, espacios y puntuación."""
    return re.sub(r"[^a-z0-9ñ]", "", imp.clave(n))


def base(n):
    """Además quita tipo de barrio, artículos, datos de la casa y escribe los números con cifras."""
    t = imp.clave(n)
    t = re.sub(r"\(.*?\)", " ", t)                                   # "(valledupar)"
    t = re.sub(r"\b(manzana|mz|casa|cs|etapa)\b.*$", " ", t)          # datos de la casa / etapa
    t = re.sub(r"[^a-z0-9ñ ]", " ", t)
    t = re.sub(r"\s+", " ", t).strip()
    while True:
        nuevo = re.sub(TIPO, "", t).strip()
        if nuevo == t:
            break
        t = nuevo
    palabras = [NUMEROS.get(w, w) for w in t.split() if w not in ARTICULOS]
    return " ".join(palabras) or imp.clave(n)


def main():
    url, cab = ver.sesion()
    barrios = ver.todo(url, cab, "barrios", "nombre", orden="nombre")
    personas = ver.todo(url, cab, "personas", "barrio", "&barrio=not.is.null")
    refs = ver.todo(url, cab, "referentes", "barrio", "&barrio=not.is.null")
    imp.pedir("POST", f"{url}/auth/v1/logout", cabeceras=cab)
    uso = collections.Counter([p["barrio"] for p in personas] + [r["barrio"] for r in refs])
    nombres = [b["nombre"] for b in barrios]

    # 1) seguros
    por_seguro = collections.defaultdict(list)
    for n in nombres:
        por_seguro[seguro(n)].append(n)
    # 2) probables: misma base, o una letra de diferencia entre bases largas
    grupos_s = list(por_seguro.values())
    por_base = collections.defaultdict(list)
    for g in grupos_s:
        por_base[base(g[0])].append(g)
    claves = list(por_base)
    unir = {k: k for k in claves}

    def raiz(k):
        while unir[k] != k:
            k = unir[k]
        return k

    for i, a in enumerate(claves):
        for b in claves[i + 1:]:
            pa, pb = a.split(), b.split()
            # Una letra de diferencia, palabra por palabra ("san marino" no es "san martin").
            if min(len(a), len(b)) >= 7 and len(pa) == len(pb) and difflib.SequenceMatcher(None, a, b).ratio() >= 0.9 \
                    and all(x == y or distancia(x, y) <= (2 if min(len(x), len(y)) >= 9 else 1) for x, y in zip(pa, pb)) \
                    and set(re.findall(r"\d+", a)) == set(re.findall(r"\d+", b)):
                unir[raiz(b)] = raiz(a)
    finales = collections.defaultdict(list)
    for k in claves:
        finales[raiz(k)].extend(por_base[k])

    escritos = collections.Counter(seguro(n) for n in nombres)

    def canonico(nombres_grupo):
        # Un nombre bien escrito: sin abreviaturas ni datos de la casa, con mayúscula inicial y tildes;
        # entre esos, la forma escrita igual más veces y la más usada.
        def puntos(n):
            limpio = not re.search(r"\b(u|urb|conj|cs|mz|casa|manzana|etapa)\b|\(", n.lower())
            titulo = all(w[0].isupper() for w in re.findall(r"[^\W\d_]{4,}", n))
            tildes = bool(re.search(r"[áéíóúÁÉÍÓÚ]", n))
            return (limpio, n != n.lower() and n != n.upper(), titulo, tildes,
                    sum(uso[m] for m in nombres if seguro(m) == seguro(n)), uso[n], -len(n))
        return max(nombres_grupo, key=puntos)

    resultado = []
    for subgrupos in finales.values():
        todos = [n for g in subgrupos for n in g]
        if len(todos) < 2:
            continue
        canon = canonico(todos)
        nivel = "seguro" if len(subgrupos) == 1 else "probable"
        resultado.append({"nivel": nivel, "nombre": canon, "variantes": sorted(set(todos) - {canon}),
                          "personas": sum(uso[n] for n in todos)})
    resultado.sort(key=lambda g: (g["nivel"] != "seguro", -g["personas"]))
    destino = imp.RAIZ / "data"
    (destino / "grupos_barrios.json").write_text(json.dumps(resultado, ensure_ascii=False, indent=1), encoding="utf-8")

    seg = [g for g in resultado if g["nivel"] == "seguro"]
    prob = [g for g in resultado if g["nivel"] == "probable"]
    unidos = sum(len(g["variantes"]) for g in resultado)
    out = ["# Barrios escritos de varias formas", "",
           f"{len(nombres)} nombres en la lista → quedarían {len(nombres) - unidos} barrios.", "",
           f"## Seguros ({len(seg)} grupos): solo cambian mayúsculas, tildes, espacios o puntuación", ""]
    out += [f"- **{g['nombre']}** ← {', '.join(f'«{v}»' for v in g['variantes'])} ({g['personas']} personas)" for g in seg]
    out += ["", f"## Probables ({len(prob)} grupos): revisar uno por uno", ""]
    out += [f"{i}. **{g['nombre']}** ← {', '.join(f'«{v}»' for v in g['variantes'])} ({g['personas']} personas)" for i, g in enumerate(prob, 1)]
    (destino / "grupos_barrios.md").write_text("\n".join(out), encoding="utf-8")
    print("\n".join(out[:3]))
    print(f"seguros: {len(seg)} grupos · probables: {len(prob)} grupos")


if __name__ == "__main__":
    main()
