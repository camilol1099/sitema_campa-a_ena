"""Asigna la comuna de cada barrio según la lista pública de barrios de Valledupar.

Fuente: Wikipedia, «Anexo:Barrios de Valledupar» (tomada del Anuario estadístico 2005 de la Alcaldía).
Uso (desde la raíz del proyecto):
    python scripts/comunas_barrios_wikipedia.py            # muestra qué haría
    python scripts/comunas_barrios_wikipedia.py --guardar  # guarda

- Compara con todas las formas en que aparece escrito cada barrio (sin tildes, mayúsculas ni "Urb.").
- Solo usa barrios con UNA comuna en la lista (los que aparecen en dos se dejan al asistente).
- Nunca toca un barrio con ubicación confirmada. Si tenía un punto sin confirmar que cae en otra
  comuna, se quita el punto y queda la comuna de la lista.
- Solo descarga una página pública; no envía ningún dato.
"""

from __future__ import annotations

import argparse
import collections
import json
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import agrupar_barrios as ag  # noqa: E402
import importar_excel as imp  # noqa: E402
import verificar_contra_excel as ver  # noqa: E402

PAGINA = "Anexo:Barrios_de_Valledupar"
CACHE = imp.RAIZ / "data" / "osm" / "wikipedia_barrios.json"
FUENTE = "Comuna según la lista de barrios de la Alcaldía (Anuario estadístico 2005), publicada en Wikipedia: https://es.wikipedia.org/wiki/Anexo:Barrios_de_Valledupar"


def lista_wikipedia():
    if not CACHE.exists():
        CACHE.parent.mkdir(parents=True, exist_ok=True)
        url = "https://es.wikipedia.org/w/api.php?" + urllib.parse.urlencode(
            {"action": "parse", "page": PAGINA, "prop": "wikitext", "format": "json", "formatversion": 2})
        datos = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "sistema-campana-mapa/0.1"}), timeout=30).read()
        CACHE.write_bytes(datos)
    texto = json.loads(CACHE.read_text(encoding="utf-8"))["parse"]["wikitext"]
    comunas = collections.defaultdict(set)
    for nombre, comuna in re.findall(r"\|align=left\|\s*(.+?)\s*\n\|\s*(?:\[\[[^|\]]*\|)?(Comuna \d)", texto):
        nombre = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]*)\]\]", r"\1", nombre).strip()
        comunas[ag.base(nombre)].add(comuna)
    return comunas


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--guardar", action="store_true")
    a = ap.parse_args()
    wiki = lista_wikipedia()
    url, cab = ver.sesion()
    _, barrios, _ = imp.pedir("POST", f"{url}/rest/v1/rpc/mapa_barrios", {}, cab)

    cambios, puntos_quitados = [], []
    for b in barrios:
        if b["confirmada"]:
            continue
        candidatas = set()
        for n in b["nombres"]:
            candidatas |= wiki.get(ag.base(n), set())
        if len(candidatas) != 1:
            continue
        comuna = candidatas.pop()
        if b["comuna"] == comuna:
            continue
        quitar_punto = b["lat"] is not None and b["comuna"] != comuna
        cambios.append((b, comuna, quitar_punto))
        if quitar_punto:
            puntos_quitados.append(f'{b["nombre"]} (el punto caía en {b["comuna"] or "zona rural"}; la lista dice {comuna})')

    print(f"Barrios a los que se asigna comuna: {len(cambios)} ({sum(b['personas'] for b, _, _ in cambios)} personas)")
    print("Puntos sin confirmar que se quitan por caer en otra comuna:", puntos_quitados or "ninguno")
    if a.guardar:
        for b, comuna, quitar in cambios:
            cuerpo = {"comuna": comuna, "ubicacion_nota": FUENTE}
            if quitar:
                cuerpo.update({"lat": None, "lon": None, "ubicacion_fuente": None})
            imp.pedir("PATCH", f"{url}/rest/v1/barrios?nombre=eq.{urllib.parse.quote(b['nombre'], safe='')}&ubicacion_confirmada=is.false",
                      cuerpo, {**cab, "Prefer": "return=minimal"})
        print("Guardado.")
    else:
        print("(Solo revisión. Para guardar: --guardar)")
    imp.pedir("POST", f"{url}/auth/v1/logout", cabeceras=cab)


if __name__ == "__main__":
    main()
