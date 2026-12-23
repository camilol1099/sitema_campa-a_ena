-- Meta de personas registradas por puesto oficial (código zona-puesto de 2023). La escribe la administradora.
create table public.metas_puesto (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique,
  meta integer not null check (meta between 1 and 100000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_by uuid default auth.uid() references auth.users (id) on delete set null
);
create index metas_puesto_created_by_idx on public.metas_puesto (created_by);
create index metas_puesto_updated_by_idx on public.metas_puesto (updated_by);
alter table public.metas_puesto enable row level security;
revoke all on public.metas_puesto from anon;
grant select, insert, update, delete on public.metas_puesto to authenticated;
create policy admin_todo on public.metas_puesto for all to authenticated
  using ((select privado.es_admin())) with check ((select privado.es_admin()));
create trigger metas_puesto_actualizado before update on public.metas_puesto
  for each row execute function privado.tocar_actualizado();
create trigger metas_puesto_historial after insert or update or delete on public.metas_puesto
  for each row execute function privado.registrar_historial();

-- Cuántas personas tiene cada referente en cada puesto oficial (codigo vacío = sin puesto o por asignar). Solo cifras.
create function public.analisis_referentes()
returns table (referente_id uuid, codigo text, personas bigint)
language sql stable security invoker set search_path = '' as $$
  select v.referente_id, pv.codigo_2023, count(distinct pe.id)
  from public.vinculos v
  join public.personas pe on pe.id = v.persona_id
  left join public.puestos_votacion pv on pv.nombre = pe.puesto_votacion
  where v.activo group by 1, 2 order by 1, 2;
$$;
revoke execute on function public.analisis_referentes() from public, anon;
grant execute on function public.analisis_referentes() to authenticated;
