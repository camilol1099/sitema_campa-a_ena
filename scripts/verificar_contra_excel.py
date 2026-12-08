"""Compara la base del sistema con el Excel de la campaña. SOLO LEE: no cambia nada.

Uso (desde la raíz del proyecto):
    python scripts/verificar_contra_excel.py "data/BD Jesús Perpiñán.xlsx"

- El Excel se interpreta con las MISMAS reglas de la importación (scripts/importar_excel.py).
- La base se lee con la sesión de la administradora de pruebas (.env.test), con RLS.
- Las personas se emparejan por `excel_numero` (el # del Excel); los líderes por nombre
  (sin tildes ni mayúsculas) o por cédula.
- Cada diferencia se clasifica con el historial: si hubo una edición o un borrado
  registrado, es un cambio hecho en el sistema; si no, queda como "sin explicación".
- Escribe el informe en data/verificacion_excel.md (datos personales: fuera de git).
"""

from __future__ import annotations

import argparse
import collections
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import importar_excel as imp  # noqa: E402

CAMPOS_PERSONA = ("nombre", "cedula", "celular", "direccion", "barrio", "puesto_votacion", "mesa",
                  "municipio_verificacion", "observaciones")
CAMPOS_LIDER = ("cedula", "celular", "direccion", "barrio", "puesto_votacion", "mesa",
                "municipio_verificacion", "coordinador")
SIN_LIDER = "Sin líder asignado"
ETIQUETA = {"municipio_verificacion": "verificación", "puesto_votacion": "puesto", "cedula": "cédula",
            "direccion": "dirección"}


def sesion():
    env = {**imp.leer_env(imp.RAIZ / ".env.local"), **imp.leer_env(imp.RAIZ / ".env.test")}
    url, key = env["NEXT_PUBLIC_SUPABASE_URL"], env["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"]
    _, s, _ = imp.pedir("POST", f"{url}/auth/v1/token?grant_type=password",
                        {"email": env["TEST_ADMIN_EMAIL"], "password": env["TEST_ADMIN_PASSWORD"]}, {"apikey": key})
    return url, {"apikey": key, "Authorization": f"Bearer {s['access_token']}"}


def todo(url, cab, tabla, select, filtro="", orden="id"):
    filas, desde = [], 0
    while True:
        _, data, _ = imp.pedir("GET", f"{url}/rest/v1/{tabla}?select={select}{filtro}&order={orden}",
                               cabeceras={**cab, "Range-Unit": "items", "Range": f"{desde}-{desde + 999}"})
        filas += data
        if len(data) < 1000:
            return filas
        desde += 1000


def igual(a, b):
    if a in ("", None) and b in ("", None):
        return True
    return str(a).strip() == str(b).strip() if a is not None and b is not None else False


def fecha(t):
    return (t or "")[:10]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("excel", type=Path)
    ap.add_argument("--informe", type=Path, default=imp.RAIZ / "data" / "verificacion_excel.md")
    a = ap.parse_args()

    esperado = imp.preparar(imp.leer(a.excel))
    url, cab = sesion()
    refs = todo(url, cab, "referentes", "id,tipo,nombre," + ",".join(CAMPOS_LIDER) + ",created_at")
    pers = todo(url, cab, "personas", "id,origen,excel_numero,created_at," + ",".join(CAMPOS_PERSONA))
    vincs = todo(url, cab, "vinculos", "persona_id,referente_id,activo,coordinador")
    hist = todo(url, cab, "historial", "tabla,registro_id,accion,cambios,fecha",
                "&accion=in.(editar,eliminar)&tabla=in.(personas,referentes)")
    imp.pedir("POST", f"{url}/auth/v1/logout", cabeceras=cab)

    ref_por_id = {r["id"]: r for r in refs}
    vinc_activos = collections.defaultdict(list)
    for v in vincs:
        if v["activo"]:
            vinc_activos[v["persona_id"]].append(v)
    # Ediciones registradas: (tabla, id) -> {campo: última fecha}
    editado = collections.defaultdict(dict)
    eliminadas = {}  # excel_numero -> [(fecha, datos)]
    lideres_eliminados = {}
    ced_previa = {}  # persona -> cédula que tuvo antes de una edición (p. ej. al pasarla a su líder)
    for h in hist:
        antes = (h["cambios"] or {}).get("antes") or {}
        despues = (h["cambios"] or {}).get("despues") or {}
        if h["accion"] == "editar" and h["tabla"] == "personas" and antes.get("cedula") and not despues.get("cedula"):
            ced_previa[h["registro_id"]] = antes["cedula"]
        if h["accion"] == "editar":
            for c in set(antes) | set(despues):
                if antes.get(c) != despues.get(c):
                    editado[(h["tabla"], h["registro_id"])][c] = max(editado[(h["tabla"], h["registro_id"])].get(c, ""), h["fecha"])
        elif h["tabla"] == "personas" and antes.get("excel_numero") is not None:
            eliminadas.setdefault(antes["excel_numero"], []).append((h["fecha"], antes))
        elif h["tabla"] == "referentes":
            lideres_eliminados[imp.clave(antes.get("nombre"))] = (h["fecha"], antes)

    # ------------------------------------------------------------------ líderes
    lid_db = [r for r in refs if r["tipo"] == "lider" and r["nombre"] != SIN_LIDER]
    por_clave = {imp.clave(r["nombre"]): r for r in lid_db}
    por_ced = {r["cedula"]: r for r in lid_db if r["cedula"]}
    id_esp_a_db = {}
    L = collections.defaultdict(list)
    usados = set()
    for l in esperado["referentes"]:
        r = por_clave.get(imp.clave(l["nombre"])) or (por_ced.get(l["cedula"]) if l.get("cedula") else None)
        if not r:
            k = imp.clave(l["nombre"])
            if k in lideres_eliminados:
                L["borrados"].append(f'**{l["nombre"]}** — borrado en el sistema el {fecha(lideres_eliminados[k][0])}')
            else:
                L["faltan"].append(f'**{l["nombre"]}** (cédula {l.get("cedula") or "—"})')
            continue
        usados.add(r["id"])
        id_esp_a_db[l["id"]] = r["id"]
        if imp.clave(r["nombre"]) != imp.clave(l["nombre"]):
            motivo = "editado en el sistema" if "nombre" in editado[("referentes", r["id"])] else "SIN edición registrada"
            L["renombrados"].append(f'Excel «{l["nombre"]}» → sistema «{r["nombre"]}» ({motivo})')
        for c in CAMPOS_LIDER:
            if not igual(l.get(c), r.get(c)):
                cuando = editado[("referentes", r["id"])].get(c)
                fila = f'**{r["nombre"]}** · {ETIQUETA.get(c, c)}: Excel «{l.get(c) or "—"}» / sistema «{r.get(c) or "—"}»'
                (L["campos_editados"] if cuando else L["campos_raros"]).append(fila + (f" (editado el {fecha(cuando)})" if cuando else ""))
    for r in lid_db:
        if r["id"] not in usados:
            L["nuevos"].append(f'**{r["nombre"]}** (creado el {fecha(r["created_at"])})')

    # ------------------------------------------------------------------ personas
    db_por_num = collections.defaultdict(list)
    for p in pers:
        if p["excel_numero"] is not None:
            db_por_num[p["excel_numero"]].append(p)

    # Si el # se repite en el Excel, se exige además la misma cédula o el mismo nombre.
    repetidos_excel = collections.Counter(e["excel_numero"] for e in esperado["personas"])

    def buscar(e):
        """La persona del sistema para la fila e: mismo #; si el # se repite, la de la misma
        cédula o el mismo nombre."""
        cands = db_por_num.get(e["excel_numero"], [])
        if len(cands) <= 1 and repetidos_excel[e["excel_numero"]] <= 1:
            return cands[0] if cands else None
        for p in cands:
            if e["cedula"] and p["cedula"] == e["cedula"]:
                return p
        for p in cands:
            if imp.clave(p["nombre"]) == imp.clave(e["nombre"]):
                return p
        return None
    tomadas = set()
    esp_lider = {v["persona_id"]: v["referente_id"] for v in esperado["vinculos"]}
    esp_coord = {v["persona_id"]: v["coordinador"] for v in esperado["vinculos"]}
    P = collections.defaultdict(list)
    per_ced = {p["cedula"]: p for p in pers if p["cedula"]}
    per_nom = collections.defaultdict(list)
    for p in pers:
        per_nom[imp.clave(p["nombre"])].append(p)

    def lideres_de(pid):
        return " + ".join(ref_por_id[v["referente_id"]]["nombre"] for v in vinc_activos[pid] if v["referente_id"] in ref_por_id) or "sin vínculo"

    ref_ced = {r["cedula"]: r for r in refs if r["cedula"]}
    tel = lambda t: "".join(ch for ch in (t or "") if ch.isdigit())[-10:]  # noqa: E731
    per_tel = collections.defaultdict(list)
    for p in pers:
        if len(tel(p["celular"])) >= 7:
            per_tel[tel(p["celular"])].append(p)
    ref_tel = {tel(r["celular"]): r for r in refs if len(tel(r["celular"])) >= 7}

    def gemelas(antes):
        """Dónde quedó la información de una persona borrada: otra persona con su cédula, un
        líder que recibió su cédula (unión), o un registro con el mismo celular o nombre."""
        obs = antes.get("observaciones") or ""
        import re as _re
        ced_obs = _re.search(r"Cédula (\d+) repetida", obs)
        cedulas = [antes.get("cedula"), ced_obs.group(1) if ced_obs else None, ced_previa.get(antes.get("id"))]
        for c in filter(None, cedulas):
            if c in per_ced:
                q = per_ced[c]
                return f'«{q["nombre"]}» con la misma cédula {c} (con {lideres_de(q["id"])})'
            if c in ref_ced:
                return f'sus datos pasaron al líder «{ref_ced[c]["nombre"]}» (misma cédula {c})'
        t = tel(antes.get("celular"))
        if len(t) >= 7:
            if t in ref_tel:
                return f'sus datos pasaron al líder «{ref_tel[t]["nombre"]}» (mismo celular)'
            for q in per_tel.get(t, []):
                return f'«{q["nombre"]}» con el mismo celular (con {lideres_de(q["id"])})'
        for q in per_nom.get(imp.clave(antes.get("nombre")), []):
            return f'«{q["nombre"]}» con el mismo nombre (con {lideres_de(q["id"])})'
        return None
    esperadas_por_lider = collections.Counter()
    for e in esperado["personas"]:
        lid_esp = id_esp_a_db.get(esp_lider.get(e["id"]))
        if lid_esp:
            esperadas_por_lider[lid_esp] += 1
        p = buscar(e)
        if p:
            tomadas.add(p["id"])
        etiqueta = f'#{e["excel_numero"]} **{e["nombre"]}**'
        if not p:
            if any(imp.clave(x[1].get("nombre")) == imp.clave(e["nombre"]) for x in eliminadas.get(e["excel_numero"], [])):
                f_, antes = next(x for x in eliminadas[e["excel_numero"]] if imp.clave(x[1].get("nombre")) == imp.clave(e["nombre"]))
                gemela = gemelas(antes)
                fila = f'{etiqueta} — borrada el {fecha(f_)}; '
                if gemela:
                    P["borradas"].append(fila + "queda " + gemela)
                else:
                    P["borradas_solas"].append(fila + "NO hay otro registro con su cédula ni su nombre")
            else:
                P["faltan"].append(f'{etiqueta} (cédula {e["cedula"] or "—"})')
            continue
        ed = editado[("personas", p["id"])]
        for c in CAMPOS_PERSONA:
            if not igual(e.get(c), p.get(c)):
                fila = f'{etiqueta} · {ETIQUETA.get(c, c)}: Excel «{e.get(c) or "—"}» / sistema «{p.get(c) or "—"}»'
                (P["campos_editados"] if c in ed else P["campos_raros"]).append(fila + (f" (editado el {fecha(ed[c])})" if c in ed else ""))
        # Líder
        actuales = [ref_por_id[v["referente_id"]]["nombre"] for v in vinc_activos[p["id"]] if v["referente_id"] in ref_por_id]
        esperado_nombre = ref_por_id[lid_esp]["nombre"] if lid_esp else SIN_LIDER
        if esperado_nombre not in actuales or len(actuales) != 1:
            P["lider_distinto"].append(f'{etiqueta}: Excel «{esperado_nombre}» / sistema «{" + ".join(actuales) or "sin vínculo"}»')
        # Coordinador del vínculo
        v_esp = next((v for v in vinc_activos[p["id"]] if v["referente_id"] == lid_esp), None)
        if v_esp and not igual(esp_coord.get(e["id"]), v_esp["coordinador"]):
            P["coordinador"].append(f'{etiqueta}: Excel «{esp_coord.get(e["id"]) or "—"}» / sistema «{v_esp["coordinador"] or "—"}»')
    for p in pers:
        if p["id"] not in tomadas:
            P["nuevas"].append(f'**{p["nombre"]}** (origen {p["origen"]}, creada el {fecha(p["created_at"])})')

    # Personas por líder
    actuales_por_lider = collections.Counter(v["referente_id"] for vs in vinc_activos.values() for v in vs)
    conteo = []
    for r in sorted(lid_db, key=lambda r: r["nombre"]):
        esp, act = esperadas_por_lider.get(r["id"], 0), actuales_por_lider.get(r["id"], 0)
        if esp != act:
            conteo.append(f'| {r["nombre"]} | {esp} | {act} | {act - esp:+d} |')
    sl = next((r for r in refs if r["nombre"] == SIN_LIDER), None)

    # ------------------------------------------------------------------ informe
    raros = len(L["faltan"]) + len(L["campos_raros"]) + len(P["faltan"]) + len(P["campos_raros"]) + len(P["borradas_solas"])
    out = ["# Verificación: sistema contra el Excel", "",
           f'Excel: {esperado["total_filas"]} filas → {len(esperado["referentes"])} líderes y {len(esperado["personas"])} personas '
           "(con las reglas de la importación).",
           f"Sistema: {len(lid_db)} líderes (sin contar «{SIN_LIDER}»), {len(pers)} personas"
           + (f", {actuales_por_lider.get(sl['id'], 0)} en «{SIN_LIDER}»." if sl else "."), "",
           "## Resumen", "",
           "| Qué | Cantidad |", "|---|---|",
           f"| **Diferencias sin explicación** (revisar) | **{raros}** |",
           f'| Líderes del Excel que faltan (sin borrado registrado) | {len(L["faltan"])} |',
           f'| Líderes borrados en el sistema | {len(L["borrados"])} |',
           f'| Líderes nuevos (creados en el sistema) | {len(L["nuevos"])} |',
           f'| Líderes con otro nombre | {len(L["renombrados"])} |',
           f'| Datos de líderes editados en el sistema | {len(L["campos_editados"])} |',
           f'| Datos de líderes distintos SIN edición registrada | {len(L["campos_raros"])} |',
           f'| Personas del Excel que faltan (sin borrado registrado) | {len(P["faltan"])} |',
           f'| Personas borradas que tenían otro registro (repetidas) | {len(P["borradas"])} |',
           f'| Personas borradas SIN otro registro (posible pérdida) | {len(P["borradas_solas"])} |',
           f'| Personas nuevas (creadas en el sistema) | {len(P["nuevas"])} |',
           f'| Datos de personas editados en el sistema | {len(P["campos_editados"])} |',
           f'| Datos de personas distintos SIN edición registrada | {len(P["campos_raros"])} |',
           f'| Personas con otro líder que el del Excel | {len(P["lider_distinto"])} |',
           f'| Coordinador distinto en el vínculo | {len(P["coordinador"])} |',
           f"| Líderes con distinto número de personas | {len(conteo)} |", ""]

    def seccion(titulo, filas, nota=""):
        out.extend([f"## {titulo} ({len(filas)})", ""])
        if nota:
            out.extend([nota, ""])
        out.extend([f"- {f}" for f in filas] or ["Ninguno."])
        out.append("")

    seccion("Diferencias SIN explicación: líderes que faltan", L["faltan"])
    seccion("Diferencias SIN explicación: datos de líderes", L["campos_raros"])
    seccion("Diferencias SIN explicación: personas que faltan", P["faltan"])
    seccion("Diferencias SIN explicación: datos de personas", P["campos_raros"])
    out.extend(["## Personas por líder: Excel vs sistema", "",
                "Solo los líderes donde el número cambia. «Excel» = personas que el Excel le asigna; "
                "«Sistema» = vínculos activos hoy.", ""])
    out.extend(["| Líder | Excel | Sistema | Diferencia |", "|---|---|---|---|", *conteo] if conteo else ["Todos coinciden."])
    out.append("")
    seccion("Personas con otro líder que el del Excel", P["lider_distinto"],
            "Incluye las que se movieron a propósito (vincular, Revisión) y las que tienen más de un referente.")
    seccion("Coordinador distinto en el vínculo", P["coordinador"])
    seccion("Líderes con otro nombre", L["renombrados"])
    seccion("Cambios hechos en el sistema: datos de líderes", L["campos_editados"])
    seccion("Cambios hechos en el sistema: datos de personas", P["campos_editados"])
    seccion("Líderes borrados en el sistema", L["borrados"])
    seccion("Personas borradas SIN otro registro (posible pérdida)", P["borradas_solas"])
    seccion("Personas borradas que tenían otro registro (repetidas)", P["borradas"])
    seccion("Líderes nuevos (no están en el Excel)", L["nuevos"])
    seccion("Personas nuevas (no están en el Excel)", P["nuevas"])

    a.informe.write_text("\n".join(out), encoding="utf-8")
    print("\n".join(out[: out.index("## Resumen") + 20]))
    print(f"\nInforme completo: {a.informe}")


if __name__ == "__main__":
    main()
