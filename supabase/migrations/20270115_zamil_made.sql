-- What Zamil made, so it can be changed later instead of made again: every picture (also the clean
-- one under the words) with its layers, and the content of every document. Kept 30 days, like the files.
create table if not exists public.zamil_made (
  uid text not null,
  id text not null,
  kind text not null,
  url text,
  data jsonb,
  at timestamptz not null default now(),
  primary key (uid, id)
);
create index if not exists zamil_made_at on public.zamil_made (at);
alter table public.zamil_made enable row level security;
revoke all on public.zamil_made from anon, authenticated;

create or replace function public.zamil_made_call(p_uid text, a jsonb) returns jsonb
language plpgsql set search_path to '' as $f$
begin
  if a ->> 'do' = 'get' then
    return (select jsonb_build_object('kind', m.kind, 'url', m.url, 'data', m.data) from public.zamil_made m where m.uid = p_uid and m.id = a ->> 'id');
  elsif a ->> 'do' = 'put' then
    if p_uid is null or octet_length(coalesce(a -> 'data', 'null'::jsonb)::text) > 300000 then return jsonb_build_object('ok', false); end if;
    insert into public.zamil_made as m (uid, id, kind, url, data) values (p_uid, left(a ->> 'id', 40), left(a ->> 'kind', 10), left(a ->> 'url', 2000), a -> 'data')
      on conflict (uid, id) do update set url = excluded.url, data = excluded.data, at = now();
    -- The newest 400 of each person.
    delete from public.zamil_made m where m.uid = p_uid and m.id in (select x.id from public.zamil_made x where x.uid = p_uid order by x.at desc offset 400);
    return jsonb_build_object('ok', true);
  elsif a ->> 'do' = 'cleanup' then
    delete from public.zamil_made where at < now() - interval '30 days';
    return jsonb_build_object('ok', true);
  end if;
  raise exception 'unknown made action';
end $f$;
revoke all on function public.zamil_made_call(text, jsonb) from public, anon, authenticated;

do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.zamil_agent_call(text,text,jsonb)'::regprocedure);
  if position('zamil_made_call' in d) > 0 then return; end if;
  n := replace(d, $r$  elsif p_action = 'cleanup' then
$r$, $r$  elsif p_action = 'made' then
    return public.zamil_made_call(v_uid, a);

  elsif p_action = 'cleanup' then
    perform public.zamil_made_call(null, '{"do":"cleanup"}'::jsonb);
$r$);
  if n = d then raise exception 'made: cleanup not found'; end if;
  execute n;
end $do$;
revoke all on function public.zamil_agent_call(text, text, jsonb) from public;
grant execute on function public.zamil_agent_call(text, text, jsonb) to anon, authenticated;
