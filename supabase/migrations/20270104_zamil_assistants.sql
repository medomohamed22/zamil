-- Specialised assistants, a permanent file library with search, and messages
-- added to a reply while it is running.
create table if not exists public.zamil_assistants (
  id text primary key,
  uid text not null,
  name text not null,
  icon text not null default 'sparkle',
  description text not null default '',
  instructions text not null,
  skills text[] not null default '{}',
  file_ids text[] not null default '{}',
  starters text[] not null default '{}',
  updated_at timestamptz not null default now()
);
create index if not exists zamil_assistants_uid on public.zamil_assistants (uid);

create table if not exists public.zamil_files (
  id text primary key,
  uid text not null,
  name text not null,
  info text not null default '',
  chars integer not null,
  parts integer not null,
  created_at timestamptz not null default now()
);
create index if not exists zamil_files_uid on public.zamil_files (uid);

create table if not exists public.zamil_file_parts (
  file_id text not null references public.zamil_files (id) on delete cascade,
  n integer not null,
  body text not null,
  words tsvector not null,
  primary key (file_id, n)
);
create index if not exists zamil_file_parts_words on public.zamil_file_parts using gin (words);

alter table public.zamil_assistants enable row level security;
alter table public.zamil_files enable row level security;
alter table public.zamil_file_parts enable row level security;
revoke all on public.zamil_assistants, public.zamil_files, public.zamil_file_parts from anon, authenticated;

do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.zamil_agent_call(text,text,jsonb)'::regprocedure);
  if position('''steer_put''' in d) > 0 then return; end if;

  n := replace(d, $r$  elsif p_action = 'cleanup' then$r$, $r$  elsif p_action = 'steer_put' then
    insert into public.zamil_pi_kv as k (key, value, updated_at) values ('steer:' || v_uid || ':' || v_id, jsonb_build_array(left(a ->> 'text', 4000)), now())
      on conflict (key) do update set value = case when jsonb_array_length(k.value) < 5 then k.value || excluded.value else k.value end, updated_at = now();
    return jsonb_build_object('ok', true);

  elsif p_action = 'steer_take' then
    delete from public.zamil_pi_kv where key = 'steer:' || v_uid || ':' || v_id returning value into a;
    return case when found then a end;

  elsif p_action = 'assistant_put' then
    perform pg_advisory_xact_lock(hashtext('zamil_asst:' || v_uid));
    select count(*) into n from public.zamil_assistants where uid = v_uid and id <> v_id;
    if n >= coalesce((a ->> 'max')::integer, 0) then return jsonb_build_object('ok', false, 'error', 'limit', 'max', (a ->> 'max')::integer); end if;
    insert into public.zamil_assistants as mine (id, uid, name, icon, description, instructions, skills, file_ids, starters)
      values (v_id, v_uid, left(a ->> 'name', 60), left(coalesce(a ->> 'icon', 'sparkle'), 20), left(coalesce(a ->> 'description', ''), 240), left(a ->> 'instructions', 6000),
        array(select jsonb_array_elements_text(coalesce(a -> 'skills', '[]'::jsonb)) limit 20),
        array(select jsonb_array_elements_text(coalesce(a -> 'file_ids', '[]'::jsonb)) limit 50),
        array(select left(x, 120) from jsonb_array_elements_text(coalesce(a -> 'starters', '[]'::jsonb)) x limit 4))
      on conflict (id) do update set name = excluded.name, icon = excluded.icon, description = excluded.description, instructions = excluded.instructions,
        skills = excluded.skills, file_ids = excluded.file_ids, starters = excluded.starters, updated_at = now() where mine.uid = v_uid;
    return jsonb_build_object('ok', found);

  elsif p_action = 'assistant_delete' then
    delete from public.zamil_assistants where id = v_id and uid = v_uid;
    return jsonb_build_object('ok', found);

  elsif p_action = 'studio' then
    return jsonb_build_object(
      'assistants', coalesce((select jsonb_agg(to_jsonb(x) - 'uid' order by x.updated_at desc) from public.zamil_assistants x where x.uid = v_uid), '[]'::jsonb),
      'files', coalesce((select jsonb_agg(to_jsonb(x) - 'uid' order by x.created_at desc) from public.zamil_files x where x.uid = v_uid), '[]'::jsonb),
      'skills', coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'description', x.description) order by x.name) from public.zamil_user_skills x where x.uid = v_uid), '[]'::jsonb));

  elsif p_action = 'kit' then
    -- Everything one run needs, in one call.
    return jsonb_build_object(
      'skills', coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'description', x.description, 'body', x.body) order by x.name) from public.zamil_user_skills x where x.uid = v_uid), '[]'::jsonb),
      'assistant', (select to_jsonb(x) - 'uid' from public.zamil_assistants x where x.id = a ->> 'assistant' and x.uid = v_uid),
      'files', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'info', x.info, 'parts', x.parts) order by x.created_at desc) from public.zamil_files x where x.uid = v_uid), '[]'::jsonb));

  elsif p_action = 'file_put' then
    perform pg_advisory_xact_lock(hashtext('zamil_file:' || v_uid));
    if pg_database_size(current_database()) > 430 * 1048576 then return jsonb_build_object('ok', false, 'error', 'server_full'); end if;
    select count(*) into n from public.zamil_files where uid = v_uid;
    if n >= coalesce((a ->> 'max_files')::integer, 0) then return jsonb_build_object('ok', false, 'error', 'limit', 'max', (a ->> 'max_files')::integer); end if;
    if (select coalesce(sum(chars), 0) from public.zamil_files where uid = v_uid) + (a ->> 'chars')::integer > coalesce((a ->> 'max_chars')::integer, 0) then
      return jsonb_build_object('ok', false, 'error', 'space');
    end if;
    insert into public.zamil_files (id, uid, name, info, chars, parts)
      values (v_id, v_uid, left(a ->> 'name', 160), left(coalesce(a ->> 'info', ''), 160), (a ->> 'chars')::integer, jsonb_array_length(a -> 'parts'));
    insert into public.zamil_file_parts (file_id, n, body, words)
      select v_id, p.ord::integer, p.x ->> 't', to_tsvector('simple', p.x ->> 'w') from jsonb_array_elements(a -> 'parts') with ordinality p(x, ord);
    return jsonb_build_object('ok', true);

  elsif p_action = 'file_delete' then
    delete from public.zamil_files where id = v_id and uid = v_uid;
    update public.zamil_assistants set file_ids = array_remove(file_ids, v_id) where uid = v_uid and v_id = any (file_ids);
    return jsonb_build_object('ok', true);

  elsif p_action = 'file_search' then
    return coalesce((select jsonb_agg(jsonb_build_object('file', r.name, 'id', r.id, 'part', r.n, 'of', r.parts, 'text', r.body) order by r.rank desc)
      from (select f.name, f.id, f.parts, p.n, p.body, ts_rank(p.words, q.q, 1) as rank
        from to_tsquery('simple', a ->> 'q') q(q), public.zamil_files f join public.zamil_file_parts p on p.file_id = f.id
        where f.uid = v_uid and p.words @@ q.q and (jsonb_array_length(coalesce(a -> 'ids', '[]'::jsonb)) = 0 or a -> 'ids' ? f.id)
        order by rank desc limit least(coalesce((a ->> 'limit')::integer, 6), 10)) r), '[]'::jsonb);

  elsif p_action = 'file_read' then
    return coalesce((select jsonb_agg(jsonb_build_object('file', f.name, 'id', f.id, 'part', p.n, 'of', f.parts, 'text', p.body) order by p.n)
      from public.zamil_files f join public.zamil_file_parts p on p.file_id = f.id
      where f.uid = v_uid and f.id = v_id and p.n between (a ->> 'from')::integer and least((a ->> 'to')::integer, (a ->> 'from')::integer + 9)), '[]'::jsonb);

  elsif p_action = 'cleanup' then$r$);
  if n = d then raise exception 'assistants: cleanup not found'; end if;
  d := n;
  n := replace(d, $r$or (key like 'ct:%' and$r$, $r$or ((key like 'ct:%' or key like 'steer:%') and$r$);
  if n = d then raise exception 'assistants: ct cleanup not found'; end if;
  execute n;
end $do$;
revoke all on function public.zamil_agent_call(text, text, jsonb) from public;
grant execute on function public.zamil_agent_call(text, text, jsonb) to anon, authenticated;
