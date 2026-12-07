"""Mapa (parte 1): carga las comunas y ubica los puestos de votación con OpenStreetMap.

Uso (desde la raíz del proyecto):
    python scripts/ubicar_puestos.py            # revisa y muestra qué haría (no escribe)
    python scripts/ubicar_puestos.py --guardar  # guarda en la base

- Comunas: límites de OpenStreetMap (Overpass). La comuna 4 no está en OSM: se calcula como
  el perímetro urbano menos las otras cinco.
- Puestos: se buscan por nombre en Nominatim (OSM), con las abreviaturas expandidas. Solo se
  aceptan resultados que sean un colegio, universidad, coliseo, edificio o un lugar (vereda,
  corregimiento). Nunca se sobrescribe un puesto que ya tenga ubicación (p. ej. puesta a mano).
- Solo se envían nombres de lugares públicos. Ningún dato de personas sale de la base.
- Respeta el límite de Nominatim (1 consulta por segundo) y se identifica con un nombre genérico.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

from shapely.geometry import Point, mapping, shape
from shapely.ops import unary_union

sys.path.insert(0, str(Path(__file__).resolve().parent))
import importar_excel as imp  # noqa: E402
import verificar_contra_excel as ver  # noqa: E402

UA = {"User-Agent": "sistema-campana-mapa/0.1"}
URBANO = "-73.32,10.53,-73.18,10.40"      # caja de la ciudad (oeste, norte, este, sur)
MUNICIPIO = "-73.75,10.95,-72.95,9.95"    # caja amplia para corregimientos
ACEPTADOS = {
    ("amenity", "school"), ("amenity", "college"), ("amenity", "university"), ("amenity", "kindergarten"),
    ("building", "school"), ("building", "university"), ("leisure", "stadium"), ("leisure", "sports_centre"),
    ("amenity", "community_centre"), ("office", "educational_institution"),
}
LUGARES = {"village", "hamlet", "town", "locality", "neighbourhood", "suburb", "isolated_dwelling"}
ABREV = [
    (r"^INST EDUC TEC\b", "Institución Educativa Técnica"), (r"^INST TEC\b", "Instituto Técnico"),
    (r"^IE\b", "Institución Educativa"), (r"^I\.?E\.?\b", "Institución Educativa"), (r"^COL\b", "Colegio"),
    (r"^CONC\b", "Concentración"), (r"^ESC\b", "Escuela"), (r"^UNIV\b", "Universidad"), (r"^MEGA COL\b", "Megacolegio"),
    (r"\bV/DUPAR\b", "Valledupar"), (r"\(SD ", "(sede "), (r"\bNO (\d)", r"No. \1"),
]
PREFIJOS = r"^(INST EDUC TEC|INST TEC|IE|COL|CONC|ESC|UNIV|MEGA COL|INSTITUCION EDUCATIVA|COLEGIO)\s+"


CACHE = imp.RAIZ / "data" / "osm"


def consulta_overpass(q):
    """Consulta Overpass; guarda la respuesta en data/osm/ para no repetirla (el servidor
    público se satura a menudo)."""
    import hashlib
    CACHE.mkdir(parents=True, exist_ok=True)
    archivo = CACHE / (hashlib.sha1(q.encode()).hexdigest()[:12] + ".json")
    if archivo.exists():
        return json.loads(archivo.read_text(encoding="utf-8"))
    d = _overpass(q)
    archivo.write_text(json.dumps(d), encoding="utf-8")
    return d


def _overpass(q):
    for espera in (0, 20, 40, 80, 120, 180):
        time.sleep(espera)
        for srv in ("https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"):
            try:
                datos = urllib.parse.urlencode({"data": q}).encode()
                r = urllib.request.urlopen(urllib.request.Request(srv, data=datos, headers=UA), timeout=120).read()
                if r[:1] == b"{":
                    return json.loads(r)
            except Exception:
                pass
    sys.exit("OpenStreetMap (Overpass) no respondió. Intente más tarde.")


def anillos(rel):
    tramos = [[(p["lon"], p["lat"]) for p in m["geometry"]] for m in rel.get("members", [])
              if m.get("role") == "outer" and m.get("geometry")]
    out = []
    while tramos:
        a = tramos.pop(0)
        cambio = True
        while cambio and a[0] != a[-1]:
            cambio = False
            for i, t in enumerate(tramos):
                if t[0] == a[-1]:
                    a += t[1:]; tramos.pop(i); cambio = True; break
                if t[-1] == a[-1]:
                    a += t[::-1][1:]; tramos.pop(i); cambio = True; break
        out.append(a)
    return out


def comunas_osm():
    d = consulta_overpass("""[out:json][timeout:90];
area["name"="Valledupar"]["boundary"="administrative"]["admin_level"="6"]->.v;
relation(area.v)["boundary"="administrative"]["admin_level"~"7|8"];
out geom;""")
    geoms = {}
    for r in d["elements"]:
        polys = [shape({"type": "Polygon", "coordinates": [a]}) for a in anillos(r) if len(a) > 3 and a[0] == a[-1]]
        geoms[r["tags"]["name"]] = unary_union(polys)
    perimetro = geoms.pop("Perímetro Urbano Valledupar", None)
    if not perimetro or not geoms:
        sys.exit("No llegaron los límites de las comunas.")
    filas = [{"nombre": n, "geometria": mapping(g), "fuente": "osm", "nota": "Límite de OpenStreetMap"} for n, g in sorted(geoms.items())]
    if "Comuna 4" not in geoms:
        resto = perimetro.difference(unary_union(list(geoms.values())))
        partes = [p for p in getattr(resto, "geoms", [resto]) if p.area > perimetro.area * 0.01]
        c4 = unary_union(partes)
        filas.append({"nombre": "Comuna 4", "geometria": mapping(c4), "fuente": "calculada",
                      "nota": "No está en OpenStreetMap: perímetro urbano menos las comunas 1, 2, 3, 5 y 6. Por confirmar."})
    for f in filas:  # GeoJSON estándar: listas, no tuplas
        f["geometria"] = json.loads(json.dumps(f["geometria"]))
    return filas


def variantes(nombre):
    base = re.sub(r"\s+", " ", nombre.replace('"', " ")).strip()
    exp = base.upper()
    for patron, rep in ABREV:
        exp = re.sub(patron, rep, exp)
    nucleo = re.sub(PREFIJOS, "", base.upper()).strip()
    vs = [exp.title(), base.title(), nucleo.title(), f"Colegio {nucleo.title()}"]
    return list(dict.fromkeys(v for v in vs if len(v) > 3))


def nominatim(q, caja):
    url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
        {"q": q + ", Valledupar, Cesar, Colombia", "format": "jsonv2", "limit": 3, "viewbox": caja,
         "bounded": 1, "addressdetails": 1})
    time.sleep(1.1)
    try:
        return json.loads(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30).read())
    except Exception:
        return []


VACIAS = {"de", "del", "la", "las", "el", "los", "y", "no", "sede", "sd", "colegio", "col", "institucion", "educativa",
          "ie", "i", "e", "inst", "educ", "tec", "tecnica", "tecnico", "instituto", "conc", "concentracion", "escuela",
          "esc", "univ", "universidad", "mega", "megacolegio", "cubierto", "valledupar", "cesar", "v", "dupar"}


def palabras(t):
    return [w for w in re.split(r"[^a-z0-9ñ]+", imp.clave(t)) if w and w not in VACIAS]


def lugares_educativos():
    """Colegios, universidades y coliseos con nombre en el municipio (una sola consulta)."""
    d = consulta_overpass("""[out:json][timeout:90];
area["name"="Valledupar"]["boundary"="administrative"]["admin_level"="6"]->.v;
(nwr(area.v)["amenity"~"school|college|university|kindergarten"]["name"];
 nwr(area.v)["leisure"~"stadium|sports_centre"]["name"];
 nwr(area.v)["building"~"school|university"]["name"];);
out center tags;""")
    out = []
    for e in d["elements"]:
        c = e.get("center") or e
        if "lat" in c:
            t = e["tags"]
            direccion = " ".join(x for x in (t.get("addr:street"), t.get("addr:housenumber")) if x) or None
            out.append({"nombre": t["name"], "lat": c["lat"], "lon": c["lon"], "direccion": direccion, "p": set(palabras(t["name"]))})
    return out


def por_palabras(nombre, candidatos):
    """Candidato de OSM cuyo nombre contiene todas las palabras importantes del puesto
    (con una letra de diferencia como máximo). Si hay varios en sitios distintos, ninguno."""
    import difflib
    ps = palabras(nombre)
    if not ps:
        return None
    def esta(w, conjunto):
        return w in conjunto or any(len(w) >= 5 and difflib.SequenceMatcher(None, w, x).ratio() >= 0.85 for x in conjunto)
    hits = [c for c in candidatos if all(esta(w, c["p"]) for w in ps)]
    sitios = {(round(c["lat"], 3), round(c["lon"], 3)) for c in hits}
    if len(sitios) == 1:
        c = hits[0]
        return {"lat": c["lat"], "lon": c["lon"], "direccion": c["direccion"], "encontrado": c["nombre"], "busqueda": "lista OSM"}
    return None


def es_colegio(nombre):
    return bool(re.match(PREFIJOS, nombre.upper())) or re.search(r"COLEGIO|ESCUELA|UNIVERSIDAD|INSTITUTO|SENA|CENTRO EDUCATIVO|COLISEO|FUNDACION", nombre.upper())


def ubicar(nombre, candidatos):
    u = por_palabras(nombre, candidatos)
    if u:
        return u
    colegio = es_colegio(nombre)
    for caja in (URBANO, MUNICIPIO):
        for q in variantes(nombre):
            for r in nominatim(q, caja):
                tipo = (r.get("category"), r.get("type"))
                # Un colegio solo se acepta como colegio; un pueblo, solo si el puesto no es un colegio.
                if (colegio and tipo in ACEPTADOS and caja == URBANO) or (not colegio and r.get("category") == "place" and r.get("type") in LUGARES):
                    a = r.get("address", {})
                    direccion = " ".join(x for x in (a.get("road"), a.get("house_number")) if x) or None
                    return {"lat": float(r["lat"]), "lon": float(r["lon"]), "direccion": direccion,
                            "encontrado": r.get("name") or r["display_name"].split(",")[0], "busqueda": q}
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--guardar", action="store_true")
    a = ap.parse_args()

    url, cab = ver.sesion()
    print("Comunas: descargando de OpenStreetMap...")
    comunas = comunas_osm()
    formas = {c["nombre"]: shape(c["geometria"]) for c in comunas}
    print("  ", ", ".join(f'{c["nombre"]} ({c["fuente"]})' for c in comunas))

    _, puestos, _ = imp.pedir("POST", f"{url}/rest/v1/rpc/mapa_puestos", {}, cab)
    pendientes = [p for p in puestos if p["personas"] > 0 and p["lat"] is None]
    print(f"Puestos con personas: {sum(1 for p in puestos if p['personas'] > 0)} · sin ubicar: {len(pendientes)}")

    print("Colegios y coliseos de OpenStreetMap: descargando...")
    candidatos = lugares_educativos()
    print(f"   {len(candidatos)} lugares con nombre")
    resultados, faltan = [], []
    for p in pendientes:
        u = ubicar(p["nombre"], candidatos)
        if u:
            pt = Point(u["lon"], u["lat"])
            u["comuna"] = next((n for n, g in formas.items() if g.contains(pt)), None)
            resultados.append((p, u))
            print(f'  ✓ {p["nombre"]:45.45} → {u["encontrado"][:45]:45} {u["comuna"] or "fuera de las comunas"}')
        else:
            faltan.append(p)
            print(f'  ✗ {p["nombre"]:45.45} → no se encontró')
    print(f"\nUbicados: {len(resultados)} · por ubicar a mano: {len(faltan)} ({sum(p['personas'] for p in faltan)} personas)")

    if a.guardar:
        imp.pedir("POST", f"{url}/rest/v1/comunas?on_conflict=nombre", comunas,
                  {**cab, "Prefer": "return=minimal,resolution=merge-duplicates"})
        ahora = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        for p, u in resultados:
            nombre = urllib.parse.quote(p["nombre"], safe="")
            imp.pedir("PATCH", f"{url}/rest/v1/puestos_votacion?nombre=eq.{nombre}&lat=is.null",
                      {"lat": u["lat"], "lon": u["lon"], "direccion": u["direccion"], "comuna": u["comuna"],
                       "ubicacion_fuente": "osm", "ubicacion_confirmada": False, "ubicado_at": ahora},
                      {**cab, "Prefer": "return=minimal"})
        print("Guardado en la base.")
    else:
        print("(Solo revisión. Para guardar: --guardar)")
    imp.pedir("POST", f"{url}/auth/v1/logout", cabeceras=cab)


if __name__ == "__main__":
    main()
