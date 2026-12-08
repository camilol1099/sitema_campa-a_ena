-- Mapa (parte 3): cuántas personas tiene cada referente por barrio y por puesto (vínculos activos).
-- Más de 1.000 filas: el servidor las pide por páginas (orden estable).
-- Solo cifras agrupadas, sin datos de personas. Security invoker: aplica RLS.
create or replace function public.mapa_por_referente()
returns table (referente_id uuid, barrio text, puesto text, personas bigint)
language sql stable security invoker set search_path = ''
as $$
  select v.referente_id, p.barrio, p.puesto_votacion, count(distinct p.id)
  from public.vinculos v
  join public.personas p on p.id = v.persona_id
  where v.activo
  group by v.referente_id, p.barrio, p.puesto_votacion
  order by 1, 2, 3;
$$;
revoke all on function public.mapa_por_referente() from public, anon;
grant execute on function public.mapa_por_referente() to authenticated;
