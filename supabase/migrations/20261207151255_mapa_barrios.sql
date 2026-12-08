-- Mapa (parte 2): barrios en el mapa.
-- Solo agrega columnas; no cambia el barrio que tiene cada persona.
--
-- igual_a: el barrio es otra forma de escribir otro ("PANAMA" → "Panamá"). Las personas
-- conservan el nombre tal como venía; el mapa las cuenta en el barrio principal.
-- Ubicación: la propone el asistente (con sus fuentes en ubicacion_nota) o la pone la
-- administradora con un clic; solo la confirmada por ella cuenta como segura.

alter table public.barrios
  add column igual_a              text references public.barrios (nombre) on update cascade on delete set null,
  add column lat                  double precision check (lat between -90 and 90),
  add column lon                  double precision check (lon between -180 and 180),
  add column comuna               text references public.comunas (nombre) on update cascade on delete set null,
  add column ubicacion_fuente     text check (ubicacion_fuente in ('asistente', 'manual')),
  add column ubicacion_confirmada boolean not null default false,
  add column ubicacion_nota       text check (length(ubicacion_nota) <= 1500),
  add column ubicado_at           timestamptz,
  add constraint barrios_lat_lon_juntos check ((lat is null) = (lon is null)),
  add constraint barrios_igual_a_otro check (igual_a is null or igual_a <> nombre);
create index barrios_igual_a_idx on public.barrios (igual_a);
create index barrios_comuna_idx on public.barrios (comuna);

-- Un barrio principal no puede ser a su vez variante de otro (un solo nivel).
create or replace function privado.barrio_un_nivel()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.igual_a is not null then
    if exists (select 1 from public.barrios where nombre = new.igual_a and igual_a is not null) then
      raise exception 'El barrio principal «%» ya es variante de otro', new.igual_a;
    end if;
    if exists (select 1 from public.barrios where igual_a = new.nombre) then
      raise exception '«%» es principal de otros barrios: no puede ser variante', new.nombre;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function privado.barrio_un_nivel() from public, anon, authenticated;
create trigger barrios_un_nivel before insert or update of igual_a on public.barrios
  for each row execute function privado.barrio_un_nivel();

-- Barrios principales con sus variantes y su número de personas (para el mapa).
create or replace function public.mapa_barrios()
returns table (
  nombre text, nombres text[], lat double precision, lon double precision, comuna text,
  fuente text, confirmada boolean, nota text, personas bigint
)
language sql stable security invoker set search_path = ''
as $$
  with g as (select coalesce(b.igual_a, b.nombre) as principal, b.nombre from public.barrios b)
  select c.nombre, array_agg(distinct g.nombre order by g.nombre), c.lat, c.lon, c.comuna,
         c.ubicacion_fuente, c.ubicacion_confirmada, c.ubicacion_nota, count(x.id)
  from public.barrios c
  join g on g.principal = c.nombre
  left join public.personas x on x.barrio = g.nombre
  where c.igual_a is null
  group by c.nombre
  order by count(x.id) desc, c.nombre;
$$;
revoke all on function public.mapa_barrios() from public, anon;
grant execute on function public.mapa_barrios() to authenticated;
