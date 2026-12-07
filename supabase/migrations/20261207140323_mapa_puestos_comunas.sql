-- Mapa (parte 1): comunas de Valledupar y ubicación de los puestos de votación.
-- Solo agrega tablas y columnas; no cambia ningún dato existente.

-- Comunas: polígono en GeoJSON (MultiPolygon, coordenadas [lon, lat]).
-- Fuente: OpenStreetMap (comunas 1, 2, 3, 5 y 6). La comuna 4 no está en OSM:
-- se calcula como el perímetro urbano menos las otras cinco (fuente 'calculada').
create table public.comunas (
  nombre     text primary key
             check (nombre = trim(nombre) and length(nombre) between 2 and 60),
  geometria  jsonb not null check (geometria ->> 'type' in ('Polygon', 'MultiPolygon')),
  fuente     text not null check (fuente in ('osm', 'calculada')),
  nota       text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id) on delete set null
);
create index comunas_created_by_idx on public.comunas (created_by);

alter table public.comunas enable row level security;
create policy "admins gestionan comunas" on public.comunas
  for all to authenticated using ((select privado.es_admin())) with check ((select privado.es_admin()));
revoke all on public.comunas from anon;

-- Ubicación de cada puesto de votación (lugares públicos: colegios, coliseos).
alter table public.puestos_votacion
  add column lat                  double precision check (lat between -90 and 90),
  add column lon                  double precision check (lon between -180 and 180),
  add column direccion            text check (length(direccion) <= 200),
  add column comuna               text references public.comunas (nombre) on update cascade on delete set null,
  add column ubicacion_fuente     text check (ubicacion_fuente in ('osm', 'manual')),
  add column ubicacion_confirmada boolean not null default false,
  add column ubicado_at           timestamptz,
  add constraint puestos_lat_lon_juntos check ((lat is null) = (lon is null));
create index puestos_votacion_comuna_idx on public.puestos_votacion (comuna);

-- Puestos con su número de personas (para el mapa). Security invoker: aplica RLS.
create or replace function public.mapa_puestos()
returns table (
  nombre text, lat double precision, lon double precision, direccion text, comuna text,
  fuente text, confirmada boolean, personas bigint
)
language sql stable security invoker set search_path = ''
as $$
  select p.nombre, p.lat, p.lon, p.direccion, p.comuna, p.ubicacion_fuente, p.ubicacion_confirmada,
         count(x.id)
  from public.puestos_votacion p
  left join public.personas x on x.puesto_votacion = p.nombre
  group by p.nombre
  order by count(x.id) desc, p.nombre;
$$;
revoke all on function public.mapa_puestos() from public, anon;
grant execute on function public.mapa_puestos() to authenticated;
