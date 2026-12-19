-- Tombstones: deleted chats, memories and projects stay deleted on every device.
-- zamil_pi_state.deleted = {"chat": {id: ms}, "memory": {id: ms}, "project": {id: ms}, "chatAll": ms}
-- (ms = when it was deleted, client clock). Entries older than 60 days are dropped.
alter table public.zamil_pi_state add column if not exists deleted jsonb not null default '{}'::jsonb;

-- Merge two tombstone sets (newest time wins) and drop entries older than 60 days.
create or replace function public.zamil_pi_tombs_merge(a jsonb, b jsonb) returns jsonb
language sql immutable set search_path = '' as $f$
  with cutoff as (select (extract(epoch from now()) * 1000)::bigint - 60::bigint * 86400000 as ms),
  kinds as (select k from unnest(array['chat', 'memory', 'project']) k),
  merged as (
    select k, coalesce(jsonb_object_agg(id, ms) filter (where id is not null), '{}'::jsonb) as m
    from kinds
    left join lateral (
      select id, max(v::bigint) as ms
      from (select key as id, value as v from jsonb_each_text(coalesce(a -> k, '{}'::jsonb))
            union all
            select key, value from jsonb_each_text(coalesce(b -> k, '{}'::jsonb))) e
      where v ~ '^[0-9]+$'
      group by id
      having max(v::bigint) > (select ms from cutoff)
      order by max(v::bigint) desc
      limit 2000
    ) x on true
    group by k
  )
  select jsonb_object_agg(k, m) || jsonb_build_object('chatAll',
    greatest(coalesce((a ->> 'chatAll')::bigint, 0), coalesce((b ->> 'chatAll')::bigint, 0)))
  from merged;
$f$;
revoke all on function public.zamil_pi_tombs_merge(jsonb, jsonb) from public, anon, authenticated;

-- True when a chat (id, updatedAt) was deleted.
create or replace function public.zamil_pi_chat_dead(p_uid text, p_id text, p_updated bigint) returns boolean
language sql stable set search_path = '' as $f$
  select exists (
    select 1 from public.zamil_pi_state s
    where s.uid = p_uid
      and ((s.deleted -> 'chat') ? p_id
           or (coalesce((s.deleted ->> 'chatAll')::bigint, 0) > 0 and coalesce(p_updated, 0) <= (s.deleted ->> 'chatAll')::bigint))
  );
$f$;
revoke all on function public.zamil_pi_chat_dead(text, text, bigint) from public, anon, authenticated;

do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.zamil_pi_call(text,text,jsonb)'::regprocedure);
  if position('zamil_pi_chat_dead' in d) > 0 then return; end if;

  -- chats_push: never bring back a deleted chat.
  n := replace(d, $r$    where octet_length(x::text) <= 1900000 and x ->> 'id' is not null
    on conflict (uid, chat_id)$r$, $r$    where octet_length(x::text) <= 1900000 and x ->> 'id' is not null
      and not public.zamil_pi_chat_dead(v_uid, x ->> 'id', coalesce((x ->> 'updatedAt')::bigint, 0))
    on conflict (uid, chat_id)$r$);
  if n = d then raise exception 'tombstones: chats_push not found'; end if;
  d := n;

  -- chats_patch: same.
  n := replace(d, $r$      continue when c ->> 'id' is null;
      select data into v_old$r$, $r$      continue when c ->> 'id' is null;
      continue when public.zamil_pi_chat_dead(v_uid, c ->> 'id', coalesce((c -> 'meta' ->> 'updatedAt')::bigint, 0));
      select data into v_old$r$);
  if n = d then raise exception 'tombstones: chats_patch not found'; end if;
  d := n;

  -- chats_delete: remember what was deleted.
  n := replace(d, $r$    if a ? 'ids' then
      delete from public.zamil_pi_chats where uid = v_uid and chat_id in (select jsonb_array_elements_text(a -> 'ids'));
    else
      delete from public.zamil_pi_chats where uid = v_uid;
    end if;$r$, $r$    if a ? 'ids' then
      delete from public.zamil_pi_chats where uid = v_uid and chat_id in (select jsonb_array_elements_text(a -> 'ids'));
      v_old := jsonb_build_object('chat', coalesce((select jsonb_object_agg(i, coalesce((a ->> 'at')::bigint, (extract(epoch from now()) * 1000)::bigint))
        from jsonb_array_elements_text(a -> 'ids') i), '{}'::jsonb));
    else
      delete from public.zamil_pi_chats where uid = v_uid;
      v_old := jsonb_build_object('chatAll', coalesce((a ->> 'at')::bigint, (extract(epoch from now()) * 1000)::bigint));
    end if;
    insert into public.zamil_pi_state (uid, memories, projects, deleted, updated_at)
    values (v_uid, '[]'::jsonb, '[]'::jsonb, public.zamil_pi_tombs_merge('{}'::jsonb, v_old), now())
    on conflict (uid) do update set deleted = public.zamil_pi_tombs_merge(public.zamil_pi_state.deleted, v_old), updated_at = now();$r$);
  if n = d then raise exception 'tombstones: chats_delete not found'; end if;
  d := n;

  -- state_get: include the tombstones.
  n := replace(d, $r$    return (select jsonb_build_object('memories', memories, 'projects', projects) from public.zamil_pi_state where uid = v_uid);$r$,
    $r$    return (select jsonb_build_object('memories', memories, 'projects', projects, 'deleted', deleted) from public.zamil_pi_state where uid = v_uid);$r$);
  if n = d then raise exception 'tombstones: state_get not found'; end if;
  d := n;

  -- state_put: merge tombstones, drop deleted items, delete deleted chats.
  n := replace(d, $r$    insert into public.zamil_pi_state (uid, memories, projects, updated_at)
    values (v_uid, coalesce(a -> 'memories', '[]'::jsonb), coalesce(a -> 'projects', '[]'::jsonb), now())
    on conflict (uid) do update set memories = excluded.memories, projects = excluded.projects, updated_at = now();
    return jsonb_build_object('ok', true);$r$, $r$    select public.zamil_pi_tombs_merge(coalesce((select deleted from public.zamil_pi_state where uid = v_uid), '{}'::jsonb), coalesce(a -> 'deleted', '{}'::jsonb))
      into v_old;
    insert into public.zamil_pi_state (uid, memories, projects, deleted, updated_at)
    values (
      v_uid,
      coalesce((select jsonb_agg(tm.x) from jsonb_array_elements(coalesce(a -> 'memories', '[]'::jsonb)) tm(x) where not ((v_old -> 'memory') ? (tm.x ->> 'id'))), '[]'::jsonb),
      coalesce((select jsonb_agg(tp.x) from jsonb_array_elements(coalesce(a -> 'projects', '[]'::jsonb)) tp(x) where not ((v_old -> 'project') ? (tp.x ->> 'id'))), '[]'::jsonb),
      v_old, now())
    on conflict (uid) do update set memories = excluded.memories, projects = excluded.projects, deleted = excluded.deleted, updated_at = now();
    delete from public.zamil_pi_chats where uid = v_uid
      and (chat_id in (select jsonb_object_keys(coalesce(v_old -> 'chat', '{}'::jsonb))) or (coalesce((v_old ->> 'chatAll')::bigint, 0) > 0 and updated_at <= (v_old ->> 'chatAll')::bigint));
    return jsonb_build_object('ok', true, 'deleted', v_old);$r$);
  if n = d then raise exception 'tombstones: state_put not found'; end if;
  execute n;
end $do$;
revoke all on function public.zamil_pi_call(text, text, jsonb) from public;
grant execute on function public.zamil_pi_call(text, text, jsonb) to anon, authenticated;
