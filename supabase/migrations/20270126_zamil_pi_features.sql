-- Pi edition: what was tried in the test edition — connected sites, a saved brand, lessons from disliked replies, design files.
-- Additive only. Rows go with the account (on delete cascade from zamil_pi_users, which zamil_account_wipe removes).
create table if not exists public.zamil_sites (
  id text primary key,
  uid text not null references public.zamil_pi_users (uid) on delete cascade,
  name text not null,
  host text not null,
  url_mark text not null,
  needs text not null default 'signin',
  status text not null default 'new',
  -- Address, sign-in details and tokens, scrambled by the web server (AES-GCM): this database can't read it.
  auth text not null,
  state_mark text unique,
  state_at timestamptz,
  tools jsonb not null default '[]'::jsonb,
  notes text not null default '',
  tools_at timestamptz,
  ask boolean not null default true,
  allowed text[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (uid, url_mark)
);
create table if not exists public.zamil_brands (
  uid text primary key references public.zamil_pi_users (uid) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.zamil_lessons (
  id text primary key,
  quality_id text,
  report jsonb not null default '{}'::jsonb,
  lesson text not null default '',
  status text not null default 'proposed',
  created_at timestamptz not null default now()
);
alter table public.zamil_sites enable row level security;
alter table public.zamil_brands enable row level security;
alter table public.zamil_lessons enable row level security;
revoke all on public.zamil_sites, public.zamil_brands, public.zamil_lessons from public, anon, authenticated;

create or replace function public.zamil_sites_call(p_secret text, p_action text, a jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare v_uid text := a ->> 'uid'; x public.zamil_sites;
begin
  if p_secret is null or not public.zamil_media_secret_ok(p_secret) then raise exception 'unauthorized'; end if;
  if v_uid is null then raise exception 'no uid'; end if;

  if p_action = 'list' then
    return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'host', s.host, 'needs', s.needs, 'status', s.status, 'ask', s.ask,
      'tools', jsonb_array_length(s.tools), 'allowed', cardinality(s.allowed)) order by s.created_at) from public.zamil_sites s where s.uid = v_uid), '[]'::jsonb);

  elsif p_action = 'get' then
    return (select to_jsonb(s) - 'state_mark' - 'state_at' from public.zamil_sites s where s.uid = v_uid and s.id = a ->> 'id');

  elsif p_action = 'add' then
    select * into x from public.zamil_sites s where s.uid = v_uid and s.url_mark = a ->> 'url_mark' for update;
    if found then
      update public.zamil_sites set needs = a ->> 'needs', name = coalesce(nullif(a ->> 'name', ''), name), auth = case when x.status = 'connected' then auth else a ->> 'auth' end where id = x.id returning * into x;
    else
      if (select count(*) from public.zamil_sites s where s.uid = v_uid) >= 10 then
        delete from public.zamil_sites s where s.id = (select id from public.zamil_sites where uid = v_uid and status = 'new' order by created_at limit 1);
        if not found then return jsonb_build_object('ok', false, 'error', 'too_many'); end if;
      end if;
      insert into public.zamil_sites (id, uid, name, host, url_mark, needs, auth)
        values (a ->> 'id', v_uid, left(a ->> 'name', 60), left(a ->> 'host', 200), a ->> 'url_mark', a ->> 'needs', a ->> 'auth') returning * into x;
    end if;
    return jsonb_build_object('ok', true, 'id', x.id, 'status', x.status, 'name', x.name);

  elsif p_action = 'begin' then
    update public.zamil_sites set auth = a ->> 'auth', state_mark = a ->> 'state_mark', state_at = now() where id = a ->> 'id' and uid = v_uid;
    return jsonb_build_object('ok', found);

  elsif p_action = 'take_state' then
    -- Once only, by the same person, within 15 minutes.
    update public.zamil_sites set state_mark = null where uid = v_uid and state_mark = a ->> 'state_mark' and state_at > now() - interval '15 minutes' returning * into x;
    if not found then return null; end if;
    return to_jsonb(x) - 'state_mark' - 'state_at';

  elsif p_action = 'save' then
    update public.zamil_sites set
      auth = coalesce(a ->> 'auth', auth), status = coalesce(a ->> 'status', status),
      tools = coalesce(a -> 'tools', tools), notes = coalesce(left(a ->> 'notes', 4000), notes),
      tools_at = case when a ? 'tools' then now() else tools_at end,
      ask = coalesce((a ->> 'ask')::boolean, ask),
      allowed = case when a ? 'allow' then (select array_agg(distinct v) from unnest(allowed || (a ->> 'allow')) v) when (a ->> 'forget')::boolean then '{}' else allowed end
      where id = a ->> 'id' and uid = v_uid;
    return jsonb_build_object('ok', found);

  elsif p_action = 'remove' then
    delete from public.zamil_sites where id = a ->> 'id' and uid = v_uid;
    return jsonb_build_object('ok', found);
  end if;
  raise exception 'unknown action %', p_action;
end $f$;
revoke all on function public.zamil_sites_call(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.zamil_sites_call(text, text, jsonb) to anon;

create or replace function public.zamil_extra_call(p_secret text, p_action text, a jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare v_uid text := a ->> 'uid';
begin
  if p_secret is null or not public.zamil_media_secret_ok(p_secret) then raise exception 'unauthorized'; end if;
  if p_action = 'brand_get' then
    return (select data from public.zamil_brands where uid = v_uid);
  elsif p_action = 'brand_brief' then
    return (select data - 'logo' from public.zamil_brands where uid = v_uid);
  elsif p_action = 'brand_put' then
    if v_uid is null or pg_column_size(a -> 'data') > 900000 then return jsonb_build_object('ok', false); end if;
    insert into public.zamil_brands as b (uid, data) values (v_uid, a -> 'data') on conflict (uid) do update set data = excluded.data, updated_at = now();
    return jsonb_build_object('ok', true);
  elsif p_action = 'brand_clear' then
    delete from public.zamil_brands where uid = v_uid;
    return jsonb_build_object('ok', found);
  elsif p_action = 'lesson_add' then
    insert into public.zamil_lessons (id, quality_id, report, lesson) values (a ->> 'id', a ->> 'quality_id', coalesce(a -> 'report', '{}'::jsonb), left(coalesce(a ->> 'lesson', ''), 400)) on conflict (id) do nothing;
    return jsonb_build_object('ok', true);
  elsif p_action = 'lesson_list' then
    return coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at desc) from (select * from public.zamil_lessons order by created_at desc limit 100) l), '[]'::jsonb);
  elsif p_action = 'lesson_active' then
    return coalesce((select jsonb_agg(l.lesson order by l.created_at) from (select lesson, created_at from public.zamil_lessons where status = 'active' and lesson <> '' order by created_at desc limit 30) l), '[]'::jsonb);
  elsif p_action = 'lesson_set' then
    if a ->> 'status' not in ('proposed', 'active', 'off') then raise exception 'bad status'; end if;
    update public.zamil_lessons set status = a ->> 'status', lesson = left(coalesce(a ->> 'lesson', lesson), 400) where id = a ->> 'id';
    return jsonb_build_object('ok', found);
  elsif p_action = 'lesson_delete' then
    delete from public.zamil_lessons where id = a ->> 'id';
    return jsonb_build_object('ok', found);
  end if;
  raise exception 'unknown action %', p_action;
end $f$;
revoke all on function public.zamil_extra_call(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.zamil_extra_call(text, text, jsonb) to anon;

-- When a disliked reply is deleted (also with its account), what the report said about it goes too; a general lesson stays.
create or replace function public.zamil_lesson_forget() returns trigger
language plpgsql security definer set search_path to '' as $f$
begin
  update public.zamil_lessons set report = '{}'::jsonb where quality_id = old.id;
  delete from public.zamil_lessons where quality_id = old.id and status <> 'active';
  return old;
end $f$;
revoke all on function public.zamil_lesson_forget() from public, anon, authenticated;
create or replace trigger zamil_lesson_forget after delete on public.zamil_quality for each row execute function public.zamil_lesson_forget();

-- Design files (svg, zip, psd…) and larger ones; the space of all Zamil files together stays within the project's 1 GB (see the functions zamil-media and zamil-upload).
update storage.buckets set file_size_limit = 51380224, allowed_mime_types = array(select distinct x from unnest(allowed_mime_types || array['image/svg+xml', 'application/zip', 'application/octet-stream']) x) where id = 'zamil-media';
update storage.buckets set file_size_limit = 51380224 where id = 'zamil-uploads';
