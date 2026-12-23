"""Resultados oficiales del Concejo de Valledupar (2019 y 2023), sumados por puesto.

Fuente: Registraduría, Observatorio Electoral → Histórico de resultados → «Archivo votación mesa a mesa», CESAR:
  https://observatorio.registraduria.gov.co/comprimidos/MMV_TERRITORIALES2023_CESAR.zip     → data/registraduria/c2023.zip
  https://observatorio.registraduria.gov.co/comprimidosTwo/MMV_TERRITORIALES2019_CESAR.zip  → data/registraduria/c2019.zip

  python scripts/cargar_resultados.py            revisa y muestra el resumen
  python scripts/cargar_resultados.py --guardar  carga (se puede repetir: reemplaza los mismos registros)

Los nombres de puesto del sistema NO se cambian: solo se anota a qué puesto oficial corresponden (codigo_2023).
"""
import collections
import csv
import io
import os
import re
import sys
import unicodedata
import urllib.parse
import zipfile

import importar_excel as imp

LISTA = "UNIDOS POR VALLEDUPAR"  # la lista de Jesús Perpiñán en 2023: solo de ella se guardan los candidatos
ESPECIALES = {"00996": "VOTOS EN BLANCO", "00997": "VOTOS NULOS", "00998": "VOTOS NO MARCADOS"}

# Nombres del sistema que no coinciden solos con el oficial.
IGUAL_A = {
    "AZUCAR BUENA LA MESA": "99-69",
    "COL HOGAR DEL NIÑO": "02-02",
    "COL MILCIADES CANTILLO": "03-01",
    "CONC ALFONSO ARAUJO COTES": "03-02",
    "COL SAN FERNANDO": "02-07",
    "LOPERENA GARUPAL": "05-02",
}
# Hay dos sedes con este nombre (02-05 y 03-04): no se adivina.
AMBIGUOS = {"IE RAFAEL VALLE MEZA"}


def clave(t):
    t = "".join(c for c in unicodedata.normalize("NFD", t) if not unicodedata.combining(c)).upper()
    t = re.sub(r"[^A-Z0-9]+", " ", re.sub(r"\bI\.\s*E\.", "IE ", t).replace(".", " "))
    t = re.sub(r"\b(COLEGIO)\b", "COL", t)
    return " ".join(t.split())


def leer(anio):
    z = zipfile.ZipFile(imp.RAIZ / "data" / "registraduria" / f"c{anio}.zip")
    archivo = next(n for n in z.namelist() if n.endswith(".csv"))
    puestos, mesas, votos = {}, collections.defaultdict(set), collections.Counter()
    for r in csv.reader(io.TextIOWrapper(z.open(archivo), encoding="utf-8")):
        if r[3] != "VALLEDUPAR" or r[11] != "CONCEJO":
            continue
        codigo, n = f"{r[4]}-{r[5]}", int(r[17])
        m = re.search(r"COMUNA\s+(\d)", r[9])
        puestos[codigo] = (" ".join(r[6].split()), f"Comuna {m[1]}" if m else None)
        mesas[codigo].add(r[7])
        lista = ESPECIALES[r[15]] if r[13] == "00000" else " ".join(r[14].split())
        votos[(codigo, lista, "")] += n
        # 00000 = voto solo por la lista, sin marcar candidato
        if anio == 2023 and lista == LISTA and r[15] != "00000":
            votos[(codigo, lista, " ".join(r[16].split()))] += n
    return (
        [{"anio": anio, "codigo": c, "nombre": n, "comuna": k, "mesas": len(mesas[c])} for c, (n, k) in sorted(puestos.items())],
        [{"anio": anio, "codigo": c, "lista": li, "candidato": ca, "votos": v} for (c, li, ca), v in sorted(votos.items())],
    )


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    datos = {a: leer(a) for a in (2019, 2023)}
    for a, (p, v) in datos.items():
        print(f"{a}: {len(p)} puestos, {sum(x['mesas'] for x in p)} mesas, {sum(x['votos'] for x in v if not x['candidato'])} votos, {len(v)} filas")

    env = {**imp.leer_env(imp.RAIZ / ".env.test"), **imp.leer_env(imp.RAIZ / ".env.local"), **os.environ}
    url, key = env["NEXT_PUBLIC_SUPABASE_URL"], env["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"]
    _, s, _ = imp.pedir("POST", f"{url}/auth/v1/token?grant_type=password",
                        {"email": env["TEST_ADMIN_EMAIL"], "password": env["TEST_ADMIN_PASSWORD"]}, {"apikey": key})
    cab = {"apikey": key, "Authorization": f"Bearer {s['access_token']}"}

    oficiales = collections.defaultdict(list)
    for p in datos[2023][0]:
        oficiales[clave(p["nombre"])].append(p["codigo"])
    _, nuestros, _ = imp.pedir("GET", f"{url}/rest/v1/puestos_votacion?select=nombre&order=nombre", cabeceras=cab)
    nombre_de = {p["codigo"]: p["nombre"] for p in datos[2023][0]}
    enlaces = {}
    for n in (x["nombre"] for x in nuestros):
        c = IGUAL_A.get(n) or (oficiales[clave(n)][0] if len(oficiales[clave(n)]) == 1 and n not in AMBIGUOS else None)
        print(f"  {n}  →  {f'{c} {nombre_de[c]}' if c else '¿?'}")
        if c:
            enlaces[n] = c

    if "--guardar" in sys.argv:
        for tabla, i, conflicto in (("puestos_electorales", 0, "anio,codigo"), ("votos_concejo", 1, "anio,codigo,lista,candidato")):
            filas = [f for a in datos for f in datos[a][i]]
            for k in range(0, len(filas), 500):
                imp.pedir("POST", f"{url}/rest/v1/{tabla}?on_conflict={conflicto}", filas[k:k + 500],
                          {**cab, "Prefer": "return=minimal,resolution=merge-duplicates"})
        for n, c in enlaces.items():
            imp.pedir("PATCH", f"{url}/rest/v1/puestos_votacion?nombre=eq.{urllib.parse.quote(n, safe='')}", {"codigo_2023": c},
                      {**cab, "Prefer": "return=minimal"})
        print("Guardado.")
    imp.pedir("POST", f"{url}/auth/v1/logout?scope=local", cabeceras=cab)


if __name__ == "__main__":
    main()
