-- File search by word forms: the app sends the keys of each part (stems, consonants), the database
-- returns the best candidates with how common each key is, and the app decides the final order.
-- Each part can also carry a note (what it is about, other words for it).
alter table public.zamil_file_parts add column if not exists note text;

create or replace function public.zamil_file_find(p_uid text, p_keys text[], p_ids text[], p_limit integer)
returns jsonb language sql stable set search_path = '' as $f$
  with files as (
    select id, name, parts from public.zamil_files where uid = p_uid and (coalesce(cardinality(p_ids), 0) = 0 or id = any (p_ids))
  ), total as (select greatest(coalesce(sum(parts), 0), 1)::numeric as n from files
  ), hits as (
    select k.key, p.file_id, p.n
    from (select distinct key from unnest(p_keys[1:48]) key where key !~ '[\\''\s]' and key <> '') k
    join public.zamil_file_parts p on p.words @@ (quote_literal(k.key))::tsquery
    where p.file_id in (select id from files)
  ), df as (select key, count(*)::numeric as c from hits group by key
  ), best as (
    select h.file_id, h.n, sum(ln(1 + (t.n - least(d.c, t.n) + 0.5) / (d.c + 0.5)) * case when left(h.key, 1) = '~' then 0.5 else 1 end) as s
    from hits h join df d using (key) cross join total t group by h.file_id, h.n order by s desc, h.n limit least(greatest(p_limit, 1), 60)
  )
  select jsonb_build_object(
    'total', (select n from total),
    'df', coalesce((select jsonb_object_agg(key, c) from df), '{}'::jsonb),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('file', f.name, 'id', f.id, 'part', p.n, 'of', f.parts, 'text', p.body, 'note', p.note) order by b.s desc)
      from best b join files f on f.id = b.file_id join public.zamil_file_parts p on p.file_id = b.file_id and p.n = b.n), '[]'::jsonb));
$f$;
revoke all on function public.zamil_file_find(text, text[], text[], integer) from public, anon, authenticated;

do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.zamil_agent_call(text,text,jsonb)'::regprocedure);
  if position('''file_find''' in d) > 0 then return; end if;
  n := replace(d, $r$to_tsvector('simple', p.x ->> 'w') from jsonb_array_elements(a -> 'parts')$r$,
    $r$case when p.x ? 'k' then array_to_tsvector(array(select distinct left(y, 80) from jsonb_array_elements_text(p.x -> 'k') y where y <> '')) else to_tsvector('simple', p.x ->> 'w') end from jsonb_array_elements(a -> 'parts')$r$);
  if n = d then raise exception 'file_find: file_put not found'; end if;
  d := n;
  n := replace(d, $r$  elsif p_action = 'file_read' then$r$, $r$  elsif p_action = 'file_find' then
    return public.zamil_file_find(v_uid, array(select jsonb_array_elements_text(coalesce(a -> 'keys', '[]'::jsonb))),
      array(select jsonb_array_elements_text(coalesce(a -> 'ids', '[]'::jsonb))), coalesce((a ->> 'limit')::integer, 40));

  elsif p_action = 'file_notes' then
    update public.zamil_file_parts p set note = left(x ->> 'note', 420),
        words = array_to_tsvector(array(select distinct left(y, 80) from jsonb_array_elements_text(x -> 'k') y where y <> ''))
      from jsonb_array_elements(a -> 'notes') x
      where p.file_id = v_id and p.n = (x ->> 'n')::integer and exists (select 1 from public.zamil_files f where f.id = v_id and f.uid = v_uid);
    return jsonb_build_object('ok', true);

  elsif p_action = 'file_read' then$r$);
  if n = d then raise exception 'file_find: file_read not found'; end if;
  execute n;
end $do$;
revoke all on function public.zamil_agent_call(text, text, jsonb) from public;
grant execute on function public.zamil_agent_call(text, text, jsonb) to anon, authenticated;
