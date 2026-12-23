-- Resultados oficiales del Concejo de Valledupar (Registraduría, archivo mesa a mesa), sumados por puesto.
-- Datos públicos y agregados: aquí no hay votantes ni personas de la campaña.
create table public.puestos_electorales (
  anio smallint not null,
  codigo text not null,            -- zona-puesto, p. ej. 02-04
  nombre text not null,
  comuna text,                     -- «Comuna 2»; vacío = corregimiento, cárcel o puesto especial
  mesas integer not null,
  primary key (anio, codigo)
);

create table public.votos_concejo (
  anio smallint not null,
  codigo text not null,
  lista text not null,             -- partido o coalición, o VOTOS EN BLANCO / NULOS / NO MARCADOS
  candidato text not null default '', -- vacío = total de la lista en el puesto
  votos integer not null check (votos >= 0),
  primary key (anio, codigo, lista, candidato),
  foreign key (anio, codigo) references public.puestos_electorales (anio, codigo) on delete cascade
);

-- A qué puesto oficial de 2023 corresponde cada nombre de la lista del sistema (no cambia el nombre).
alter table public.puestos_votacion add column codigo_2023 text;

alter table public.puestos_electorales enable row level security;
alter table public.votos_concejo enable row level security;
revoke all on public.puestos_electorales, public.votos_concejo from anon;
grant select, insert, update, delete on public.puestos_electorales, public.votos_concejo to authenticated;
create policy admin_todo on public.puestos_electorales for all to authenticated
  using ((select privado.es_admin())) with check ((select privado.es_admin()));
create policy admin_todo on public.votos_concejo for all to authenticated
  using ((select privado.es_admin())) with check ((select privado.es_admin()));

-- Por puesto de 2023: votos del candidato, de su lista y válidos, y cuántas personas registradas votan ahí hoy.
-- De las personas solo sale el número.
create function public.analisis_puestos(p_lista text, p_candidato text)
returns table (codigo text, nombre text, comuna text, mesas integer, validos bigint, lista bigint, candidato bigint, personas bigint)
language sql stable security invoker set search_path = '' as $$
  with v as (
    select x.codigo,
      sum(x.votos) filter (where x.candidato = '' and x.lista not in ('VOTOS NULOS', 'VOTOS NO MARCADOS')) as validos,
      sum(x.votos) filter (where x.candidato = '' and x.lista = p_lista) as lista,
      sum(x.votos) filter (where x.candidato = p_candidato and x.lista = p_lista) as candidato
    from public.votos_concejo x where x.anio = 2023 group by x.codigo
  ), g as (
    select pv.codigo_2023 as codigo, count(*) as personas
    from public.personas pe join public.puestos_votacion pv on pv.nombre = pe.puesto_votacion
    where pv.codigo_2023 is not null group by 1
  )
  select e.codigo, e.nombre, e.comuna, e.mesas, coalesce(v.validos, 0), coalesce(v.lista, 0),
         coalesce(v.candidato, 0), coalesce(g.personas, 0)
  from public.puestos_electorales e
  left join v on v.codigo = e.codigo left join g on g.codigo = e.codigo
  where e.anio = 2023 order by e.codigo;
$$;

-- Votos por lista en toda la ciudad, por año.
create function public.analisis_listas()
returns table (anio smallint, lista text, votos bigint)
language sql stable security invoker set search_path = '' as $$
  select x.anio, x.lista, sum(x.votos) from public.votos_concejo x
  where x.candidato = '' group by x.anio, x.lista order by x.anio, 3 desc, 2;
$$;

-- Votos de cada candidato de una lista en 2023.
create function public.analisis_candidatos(p_lista text)
returns table (candidato text, votos bigint)
language sql stable security invoker set search_path = '' as $$
  select x.candidato, sum(x.votos) from public.votos_concejo x
  where x.anio = 2023 and x.lista = p_lista and x.candidato <> '' group by 1 order by 2 desc, 1;
$$;

-- Nombres de puesto del sistema que no se sabe a qué puesto oficial corresponden.
create function public.analisis_sin_puesto()
returns table (nombre text, personas bigint)
language sql stable security invoker set search_path = '' as $$
  select pv.nombre, count(*) from public.personas pe
  join public.puestos_votacion pv on pv.nombre = pe.puesto_votacion
  where pv.codigo_2023 is null group by 1 order by 2 desc, 1;
$$;

revoke execute on function public.analisis_puestos(text, text), public.analisis_listas(),
  public.analisis_candidatos(text), public.analisis_sin_puesto() from public, anon;
grant execute on function public.analisis_puestos(text, text), public.analisis_listas(),
  public.analisis_candidatos(text), public.analisis_sin_puesto() to authenticated;
