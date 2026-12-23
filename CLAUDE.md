# Sistema de campaña – Jesús Perpiñán (Concejo de Valledupar)

Sistema web privado para que la administradora de la campaña (Ena Arredondo) organice a las personas
que apoyan la campaña según quién las trae. El mapa ya NO es el centro del sistema; queda para después.

## Cómo trabajar en este repo (reglas)

- **Antes de implementar algo que no esté en este archivo, pregúntale al desarrollador.** Nada de funciones extra.
- Primero que funcione; después se mejora. Cambios pequeños y revisables.
- Responde y escribe la interfaz en español (Colombia), en lenguaje sencillo para la clienta.
- **Datos personales sensibles (Ley 1581 de 2012):** nunca subas a git el Excel ni datos reales.
  `data/` y `.env*` están en `.gitignore`. Nunca pongas la `service_role key` en código del navegador.
- **No modificar los datos del Excel al importarlos.** Se importan tal cual; las inconsistencias se marcan, no se corrigen.
- Si hay duda sobre cómo unificar un barrio o un dato ambiguo, **pregúntale al desarrollador**; mientras tanto queda "sin asignar".

## Alcance por fases

La estructura es la misma en las tres fases: un **referente** (quien trae gente) y sus **personas**.

| Fase | Eje | Referente | Qué se ve |
|---|---|---|---|
| 1 | Líderes | Líder | Lista de líderes → al tocar uno, sus personas → al tocar una persona, toda su información |
| 2 | Empresarios | Empresario | Igual que fase 1 |
| 3 | Aliados políticos | Aliado | Igual que fase 1 |

Construye las pantallas **una sola vez, parametrizadas por tipo de referente**, para que las fases 2 y 3 sean
casi solo configuración.

### Reglas de visualización
- **Ficha del referente (líder, empresario, aliado):** NO mostrar dirección ni teléfono (se guardan, pero no se muestran).
  Mostrar: nombre, tipo, barrio, datos propios del tipo, cuántas personas tiene y su lista.
- **Ficha de la persona:** mostrar toda su información.
- La información se actualiza constantemente: crear, editar y vincular desde la web; cada cambio queda registrado.

### Fase 1 (MVP), en este orden
1. Login (un solo usuario administrador).
2. Lista de líderes con búsqueda y número de personas de cada uno.
3. Ficha del líder (sin dirección ni teléfono) con la lista de sus personas.
4. Ficha completa de la persona.
5. Crear y editar líderes y personas; vincular una persona a un líder.
6. Importar el Excel (cuando llegue el nuevo), sin modificar sus valores.

## Stack

- **Next.js** (App Router, TypeScript) + **Tailwind**. Marca: verde `#214820`, verde hoja `#48a733`,
  acento `#e8431e` (solo alertas), tipografía **Poppins**.
- **Supabase**: Postgres + Auth + API automática (`supabase-js`) + RLS. Sin servidor aparte.
- Migraciones versionadas en `supabase/migrations/` (Supabase CLI).
- Despliegue: Vercel.

## Modelo de datos

Todas las tablas con `id uuid`, `created_at`, `updated_at` (trigger), `created_by`, `updated_by`.

### `referentes` (líderes, empresarios y aliados en una sola tabla)
| Campo | Notas |
|---|---|
| `tipo` | `lider` \| `empresario` \| `aliado` |
| `nombre` | obligatorio |
| `cedula` | única si existe |
| `celular`, `direccion` | se guardan, **no se muestran** en la ficha |
| `barrio`, `municipio` | de las listas `barrios` y `municipios` |
| `puesto_votacion`, `mesa`, `municipio_verificacion`, `coordinador` | del propio referente (líderes que en el Excel estaban vinculados a sí mismos); sí se muestran |
| Solo empresario: `empresa` | |
| Solo aliado: `zona_influencia` | |

(Sin meta de personas, notas, sector ni partido/movimiento: se quitaron a pedido del desarrollador.)

### `personas`
| Campo | Notas |
|---|---|
| `nombre` | obligatorio |
| `cedula` | **única si existe** (puede faltar) |
| `celular`, `direccion` | |
| `barrio` | de la lista `barrios` |
| `municipio_verificacion` | `Valledupar`, `No vota en el municipio`, `No está en el censo`, `Errado`, `Cancelado` o vacío (sin verificar) |
| `puesto_votacion` | de la lista `puestos_votacion` |
| `mesa` | |
| `observaciones` | |

### Listas: `barrios`, `municipios`, `puestos_votacion`
Una columna `nombre` (llave primaria, sin espacios sobrantes). `referentes.barrio`, `referentes.municipio`,
`personas.barrio` y `personas.puesto_votacion` guardan el nombre con llave foránea `on update cascade`.
En los formularios se elige de una lista con búsqueda; si no aparece, se agrega como nuevo
(se compara sin tildes ni mayúsculas para no duplicar). Antes de agregar, la lista muestra los nombres
«parecidos» (`nombresParecidos` en `lib/catalogos.ts`: sin «urb.», «barrio», artículos; romanos como cifras;
una o dos letras de diferencia; los números deben coincidir) para no crear repetidos. Al importar el Excel, los nombres que falten
se agregan a la lista tal como vienen; unificar variantes se consulta con el desarrollador.
| `autorizacion_datos`, `fecha_autorizacion` | Ley 1581 |
| `origen` | `excel_2025` \| `manual` |
| `excel_numero` | el `#` original del Excel, si viene de ahí |

### `vinculos` (persona ↔ referente)
| Campo | Notas |
|---|---|
| `persona_id`, `referente_id` | único por par |
| `coordinador` | texto; en el Excel el coordinador va por persona |
| `fecha_vinculo`, `activo`, `nota` | |

Una persona **puede** tener vínculos con varios referentes (por ejemplo, un líder y un empresario).
La interfaz debe avisar cuando una persona ya está con otro referente.

### `historial`
`tabla`, `registro_id`, `accion` (`crear`/`editar`/`vincular`/`desvincular`), `cambios` (jsonb: antes y después), `usuario`, `fecha`. Se llena con triggers.

### `admins`
`user_id` de quien puede entrar.

## Seguridad

- RLS activo en **todas** las tablas. Política `to authenticated using (privado.es_admin()) with check (privado.es_admin())`.
- `privado.es_admin()`: `security definer`, `set search_path = ''`, en el esquema `privado` (no expuesto);
  quitar `execute` a `public` y `anon`.
- Vistas con `security_invoker = true`. Funciones de consulta como `security invoker`.
- Registro de usuarios desactivado en Supabase Auth; MFA para la administradora.
- Búsquedas sin armar filtros `.or()` con texto crudo del usuario.
- Probar con la `anon key` sin sesión: toda consulta debe devolver vacío.

## Datos reales (desde el 2026-11-05)

Ya no hay datos ficticios (se quitó `supabase/seed.sql`). Se usan los datos reales del Excel; todas las personas
autorizaron el tratamiento de datos. Por ahora solo líderes y sus personas (sin empresarios ni aliados).

- Importación: `python scripts/importar_excel.py "data/BD Jesús Perpiñán.xlsx"` revisa y escribe
  `data/informe_importacion.md`; con `--subir` sube los datos (solo si la base está vacía).
  `scripts/vaciar_datos_prueba.sql` vacía la base antes de importar.
- El mapeo de columnas del Excel está en `COLUMNAS` dentro del script.
- Líder vinculado a sí mismo (o un par de `MISMO_LIDER`): solo líder, con los datos de su fila; no es persona.
- Cédula repetida: la primera fila conserva la cédula; las demás quedan sin cédula y con observación.
- Líderes escritos distinto solo por mayúsculas/tildes se unen en uno.
- Nadie puede ser persona y líder a la vez: la fila con la misma cédula o el mismo nombre de un líder no se crea
  como persona; sus datos completan los que le falten al líder.
- Barrios que Excel convirtió en fecha o número se corrigen con `BARRIO_CORREGIDO` (aprobado por el desarrollador).
- "No se encuentra en el censo" del Excel se guarda como `No está en el censo`.

## Sin líder y panel de Revisión (desde el 2026-11-06)

- Nadie queda sin líder: quien no tiene uno queda con el líder especial **"Sin líder asignado"** (`lib/sin-lider.ts`),
  con toda su información. Pasa al crear sin referente, al importar y con los que ya existían. Al vincularla a un
  líder real, el vínculo con "Sin líder asignado" se desactiva solo.
- **Revisión** (`/revision`, pestaña con contador): personas que el sistema no sabe resolver: sin líder, cédula fuera
  de 6–10 dígitos y cédula repetida en el Excel. Se corrigen ahí mismo (`arreglarPersona`); un repetido que es la
  misma persona se puede borrar (`eliminarPersona`, queda en el historial).

## Despliegue, latido y pruebas de aceptación (desde el 2026-11-09)

- **Vercel** (`vercel.json`): región `gru1` (São Paulo, junto a la base de Supabase en `sa-east-1`).
  Variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `ANTHROPIC_API_KEY`, `CRON_SECRET`.
- **Latido** (`/api/latido`, Vercel **Schedules** en `vercel.json` → `schedules.latido`, cada 6 horas, hora de Bogotá;
  desde el 2026-11-10 reemplaza a `crons`, no tener ambos): llama 3 veces a `public.latido()` (solo devuelve la
  hora) para que Supabase no pause el proyecto por 7 días sin uso. Es la única ruta sin sesión; si existe
  `CRON_SECRET`, exige `Authorization: Bearer <CRON_SECRET>` (Vercel lo envía solo).
- **Límite del plan Hobby: 5.000 ejecuciones de Schedules al mes** (las automáticas y las de "Run Schedule" suman).
  Cada 6 horas son ~124 al mes. No bajar de cada hora (~744) sin consultarlo; si se pasa, Vercel bloquea las
  ejecuciones hasta el siguiente periodo.
- Sin sesión, las rutas `/api/*` responden 401 con un mensaje (no redirigen al login).
- **Pruebas de aceptación** (`scripts/aceptacion.mjs`, `npm run test:aceptacion`): 46 pruebas en un navegador real
  contra la app en `localhost:3107` (o la URL que se le pase). Crean y borran registros "Prueba Aceptacion …"
  (cédulas 91003…) en la base real y dejan rastro en el historial. Correrlas antes de cada despliegue.

## Mapa (parte 1, desde el 2026-12-07)

- Pestaña **Mapa** (`/mapa`, `components/mapa/`): OpenStreetMap con Leaflet (sin Google, sin claves). Leaflet se
  carga solo en el navegador (`next/dynamic` con `ssr: false`). La pestaña no se precarga (`prefetch: false`).
- **Comunas** (tabla `comunas`, GeoJSON): 1, 2, 3, 5 y 6 de OpenStreetMap; la 4 no está en OSM y se calculó como
  perímetro urbano menos las otras (`fuente = 'calculada'`, borde punteado, por confirmar).
- **Puestos de votación**: columnas `lat`, `lon`, `direccion`, `comuna`, `ubicacion_fuente` (`osm`|`manual`),
  `ubicacion_confirmada`. `scripts/ubicar_puestos.py` (una vez; `--guardar` para escribir) los busca en OSM;
  los que faltan se ubican con un clic en el mapa («Por ubicar») y quedan `manual` y confirmados.
  Respuestas de OSM en caché en `data/osm/`. A OSM solo se envían nombres de lugares, nunca datos de personas.
- Las cifras por comuna son **por dónde votan** (puesto), no por dónde viven. Nombres de puesto que solo cambian en
  mayúsculas o tildes se muestran como uno (`agruparPuestos` en `lib/mapa.ts`), sin cambiar los datos.
- Parte 3 (2026-12-08): botón «Pines / Calor» sobre el mapa. La capa de calor (`components/mapa/calor.ts`, sin librerías)
  pinta manchas de verde a rojo por barrio («Dónde viven») o por puesto («Dónde votan»); solo cuenta lo que tiene punto.
  Selector «Líder» en el panel: `mapa_por_referente()` (vínculos activos, solo cifras por barrio y puesto, más de 1.000 filas:
  se pide por páginas) y `filtrarPorReferente` en `lib/mapa.ts`; pines, calor, comunas y listas «Quiénes viven/votan aquí»
  muestran solo la gente de ese líder, y se avisa cuántas no tienen barrio o puesto.
  Al elegir un líder el mapa se acerca a sus barrios y puestos; «Ver todos» vuelve a la ciudad.
- «Barrios por confirmar» (pestaña «Por ubicar»): casillas para marcar varios y confirmarlos juntos
  (`confirmarUbicacionBarrios`).

## Mapa (parte 2: barrios, desde el 2026-12-07)

- **Nombres unificados** (`barrios.igual_a`, un solo nivel, trigger `privado.barrio_un_nivel`): 436 nombres → 232 barrios,
  aprobado por el desarrollador (grupos en `scripts/agrupar_barrios.py`; registro en `data/registro_barrios_unificados.md`).
  Las personas conservan el barrio tal como venía; `mapa_barrios()` cuenta por el barrio principal.
- **Comuna de cada barrio**: `scripts/comunas_barrios_wikipedia.py` (lista de la Alcaldía, Anuario 2005, en Wikipedia
  «Anexo:Barrios de Valledupar»); el resto lo propone el asistente. La comuna cuenta aunque el barrio no tenga punto.
- **Asistente ubicador** (`lib/ubicar-barrio.ts`, acción `ubicarBarrioConAsistente`): Claude Haiku con búsqueda web
  (máx. 2 por barrio, `web_search_20250305` sin `user_location`: la API no acepta el país CO) y búsqueda en OpenStreetMap.
  No inventa coordenadas; devuelve la comuna según sus fuentes. Si su punto es solo una estimación y cae en otra comuna,
  se descarta el punto y queda la comuna. Todo queda **sin confirmar** (`ubicacion_fuente = 'asistente'`, nota con
  fuentes) hasta que la administradora lo confirme o lo mueva. Unos 20 s y ~US$0,014 por barrio. Solo se envían
  nombres de lugares, nunca datos de personas. `maxDuration = 120` en la página del mapa.
- **Fondo «Mapa / Satélite»** (botón sobre el mapa): calles de OpenStreetMap o satélite de Esri World Imagery con nombres
  de lugares (Reference/World_Boundaries_and_Places), crédito «Esri, Vantor, Earthstar Geographics, and the GIS User
  Community». Imágenes de 3 a 5 años según Esri; licencia: Esri Master License Agreement (revisar antes de crecer el uso).
  CSP: img-src incluye server.arcgisonline.com. Todo lo demás (comunas, barrios, puestos, ubicar con clic) funciona igual.
- Comunas de 32 barrios más, revisadas a mano contra las páginas de Wikipedia de cada comuna (nota «Revisado a mano por
  Claude Code»). A 2026-12-07: 883 de 1.132 personas con barrio ya cuentan en su comuna.
- Puntos de barrios buscados sin el asistente (2026-12-07): etiquetas de barrios del mapa base de Esri (capa «City large scale»
  de World_Basemap_v2, más parques/colegios con el nombre del barrio como pista) y conjuntos dibujados en OpenStreetMap.
  Todos sin confirmar y con nota de la fuente. A esa fecha: 132 de 224 barrios con punto (951 personas), 980 de 1.132 en su comuna.
- Marcadores en forma de pin (2026-12-08): barrios verde hoja con 🏠, puestos verde oscuro con 🗳️ y su cifra;
  tamaño según personas, borde punteado = sin confirmar, naranja = elegido (`.pin-barrio` en `app/globals.css`).
- Botones del asistente en el mapa ocultos (`ASISTENTE_EN_MAPA = false` en `components/mapa/mapa-campana.tsx`) para no gastar créditos.
- Mapa: capa de barrios (verde hoja), «Dónde viven / Dónde votan» por comuna, ficha del barrio con quiénes viven ahí,
  y «Por ubicar» con el botón para ubicar los pendientes con el asistente (se puede detener).

## Análisis electoral (etapas 1 y 2, desde el 2026-12-22)

Une al sistema la propuesta de «inteligencia electoral» de IN-NOVA (documento de la doctora, piloto 2027).

- Pestaña **Análisis** (`/analisis`, `lib/electoral.ts`, `components/analisis/`): votos de Jesús Perpiñán en 2023 por puesto y comuna
  frente a las personas registradas hoy; listas al Concejo de 2019 y 2023 con sus curules (cifra repartidora, 18 por votos + 1 de oposición).
- Datos: `puestos_electorales` y `votos_concejo` (solo sumas por puesto, del archivo mesa a mesa de la Registraduría). Se cargan con
  `python scripts/cargar_resultados.py --guardar` (se puede repetir). 2023: lista «Unidos por Valledupar», 1.651 votos, segundo a 14 votos.
- `puestos_votacion.codigo_2023` dice a qué puesto oficial corresponde cada nombre (los nombres no se cambian). «IE RAFAEL VALLE MEZA»
  tiene dos sedes (02-05 y 03-04): queda sin asignar hasta que el desarrollador decida.
- **Regla:** al análisis solo pasan totales por puesto, nunca datos de personas. Los resultados son de uso interno, no se divulgan.
- Personas registradas no son votos: no presentarlas como pronóstico.
- **Metas (etapa 2)**: `metas_puesto` (una por puesto oficial, la escribe la administradora; queda en el historial). Es de personas
  registradas, no de votos; el sistema no sugiere metas. Al tocar un puesto: su meta y quién trae gente ahí. «Avance por líder»:
  `analisis_referentes()` (solo cifras). Una persona con dos referentes cuenta en los dos.
- **Es un trabajo aparte del ya entregado**: no publicar la pestaña hasta que el desarrollador lo diga.
- Etapas siguientes, **sin construir y por confirmar**: 3) simulador de curules, solo si acierta
  al probarlo con 2023; después, acceso para líderes, noticias e informes. Pendientes legales: autorizaciones con soporte, dato del censo
  por persona, roles de acceso y contrato/propiedad del código con IN-NOVA.

## Eliminar registros (desde el 2026-11-10)

- Botón "Eliminar" en la ficha de la persona y "Eliminar líder/empresario/aliado" en la ficha del referente,
  con confirmación (`eliminarPersona`, `eliminarReferente` en `app/(privado)/acciones.ts`).
- Al borrar un referente **sus personas no se borran**: las que no tienen otro referente activo pasan a
  "Sin líder asignado" (la confirmación dice cuántas). "Sin líder asignado" no se puede borrar.
- El trigger de historial guarda una copia completa de lo borrado (`accion = 'eliminar'`, `cambios.antes`).

## Copia de seguridad en CSV (desde el 2026-11-09)

- Menú de la cuenta → "Copia de seguridad": descarga `personas`, `referentes` y `vinculos` (o las 3) desde
  `app/api/exportar/route.ts` (`?tabla=`). Sesión + `soy_admin()`, RLS; todas las filas de a 1000.
- `lib/csv.ts`: separador `;`, BOM UTF-8 (abre bien en Excel en español), y apóstrofo delante de textos que
  empiezan por `=`, `@` o `+`/`-` sin ser número (contra fórmulas). Columnas extra para leerlo sin cruzar tablas:
  personas → `referentes_activos`, `coordinadores`; vínculos → nombres y cédula.
- Los archivos tienen datos personales (Ley 1581): guardarlos en un lugar seguro, nunca en git.

## Asistente de IA (desde el 2026-11-06)

- Botón "Asistente" en la barra superior → panel de vidrio (`components/asistente.tsx`). La conversación no se guarda.
- Servidor: `app/api/asistente/route.ts` (sesión + `soy_admin()`, RLS; nunca service_role). Modelo en
  `lib/asistente/config.ts` (`MODELO`). Clave `ANTHROPIC_API_KEY` solo en el servidor.
- Herramientas en `lib/asistente/herramientas.ts`: solo supabase-js parametrizado, máximo 50 resultados.
  Las `proponer_*` no guardan: muestran una tarjeta y al confirmar se usan las acciones de los formularios.
- El asistente sí muestra cédula completa, celular y dirección de las **personas** (`buscar_personas`, `ver_persona`,
  y `con_contacto` en `ver_referente` / `personas_con_problemas`): la administradora está autorizada (pedido del
  2026-11-06). De los referentes no los muestra (regla de la ficha del referente).
- Archivos .xlsx/.csv: se leen en el navegador (SheetJS desde cdn.sheetjs.com, nunca `xlsx` 0.18.5 de npm).
  Al modelo solo van hojas, encabezados, 5 filas de ejemplo y el número de filas.
- Importación (`lib/importacion.ts`, `lib/campana.ts` + `app/(privado)/importacion.ts`): el formato de Excel de la
  campaña lo entiende el código (reglas en `docs/FORMATO_EXCEL.md`); el modelo solo da el filtro
  (`filtrar_importacion`) o, si el formato no se reconoce, el mapeo (`proponer_mapeo`). Una vista previa por
  secciones y un solo lote (`importar_lote`): crea líderes y personas y completa líderes existentes (solo campos
  vacíos). "Deshacer lote" (`deshacer_lote`) borra lo creado y restaura lo completado si nadie lo editó después.
- **Importar Excel sin el asistente** (2026-12-10): pantalla `/importar` (botón «Importar Excel» en Líderes; no gasta IA).
  Reconoce otras plantillas (`SINONIMOS` / `proponerColumnas` en `lib/campana.ts`), la usuaria corrige las columnas y puede
  elegir un líder para todo el archivo. Personas que ya existen: se completan solo campos vacíos (`importar_lote(p_completar_personas)`,
  se deshace con el lote). Cédula no válida o repetida en el archivo: la persona se importa sin cédula y con nota → Revisión
  (`MARCA_NO_VALIDA` / `MARCA_REPETIDA`). Detalle en `docs/FORMATO_EXCEL.md`.
- Cédula: una sola regla (`limpiarCedula` en `lib/validacion.ts`): sin puntos/espacios/comas, 6 a 10 dígitos;
  una cédula no puede estar en personas y referentes a la vez (también lo impide un trigger en la base).

## Datos de origen (Excel del año pasado, referencia)

`data/BD Jesús Perpiñán.xlsx`, hoja **BD** (encabezados en la fila 8): 1.980 filas. Columnas:
`#, NOMBRE, CÉDULA, CELULAR, DIRECCIÓN, BARRIO, Puesto de Votación, Mesa, Municipio, Lider, Coordinador`.

- 129 líderes (columna `Lider`) → se importan como `referentes` tipo `lider`; cada fila crea su `vinculo`.
- 13 coordinadores (columna `Coordinador`) → texto en `vinculos.coordinador`.
- Inconsistencias conocidas (marcar, no corregir): 157 sin cédula, 125 sin celular, 678 sin dirección,
  772 sin barrio, 5 sin líder, 29 cédulas repetidas (15 con líderes distintos),
  `Puesto de Votación` con `-` = vacío, `Mesa` con valores mixtos, `Municipio` vacío = sin verificar.
- Algunas cédulas vienen con formato (`77'023.344`): guardar solo dígitos.

## Estructura sugerida

```
app/            pantallas (login, referentes/[tipo], referentes/[tipo]/[id], personas/[id])
components/     componentes compartidos (listas, fichas, formularios)
lib/supabase/   clientes (navegador y servidor)
supabase/migrations/
scripts/        importación del Excel
data/           Excel y archivos sensibles (fuera de git)
```

## Pendiente de confirmar con la clienta
- Qué significa "200 casas" en el eje 1 (¿meta de casas por visitar? ¿meta de personas?).
- Qué campos extra quiere para empresarios y aliados.
- Si la cédula del referente se muestra en su ficha.
