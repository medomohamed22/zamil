-- The test edition: its own copy of every Zamil table and function in the schema zamil_beta.
-- Nothing here reads or writes the Pi edition's tables. The schema is not reachable through the
-- API; the server uses the public.zamil_beta_* functions, which ask for the edition's own secret
-- (vault: zamil_beta_secret, created by hand).
-- After changing a public.zamil_* function or table, run: select zamil_beta.sync();

create schema if not exists zamil_beta;
revoke all on schema zamil_beta from public;

create or replace function zamil_beta.sync() returns text
language plpgsql set search_path to '' as $f$
declare r record; d text; tables integer := 0; cols integer := 0; fns integer := 0; bad text;
begin
  perform set_config('check_function_bodies', 'off', true);

  for r in select c.oid, c.relname from pg_catalog.pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      and (c.relname like 'zamil\_%' or c.relname in ('agent_runs', 'media', 'shares'))
      -- From before Pi sign-in; no longer used.
      and c.relname not in ('zamil_subscriptions', 'zamil_chats', 'zamil_user_state')
  loop
    if to_regclass(format('zamil_beta.%I', r.relname)) is null then
      execute format('create table zamil_beta.%I (like public.%I including all)', r.relname, r.relname);
      execute format('alter table zamil_beta.%I enable row level security', r.relname);
      tables := tables + 1;
    else
      for d in select format('alter table zamil_beta.%I add column %I %s%s', r.relname, a.attname, format_type(a.atttypid, a.atttypmod),
            coalesce(' default ' || pg_get_expr(ad.adbin, ad.adrelid), '') || case when a.attnotnull and ad.adbin is not null then ' not null' else '' end)
          from pg_catalog.pg_attribute a left join pg_catalog.pg_attrdef ad on ad.adrelid = a.attrelid and ad.adnum = a.attnum
          where a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
            and not exists (select 1 from pg_catalog.pg_attribute b where b.attrelid = to_regclass(format('zamil_beta.%I', r.relname)) and b.attname = a.attname and not b.attisdropped)
      loop
        execute d;
        cols := cols + 1;
      end loop;
    end if;
  end loop;

  for r in select c.conname, t.relname, pg_get_constraintdef(c.oid) as def from pg_catalog.pg_constraint c join pg_catalog.pg_class t on t.oid = c.conrelid
    where c.contype = 'f' and c.connamespace = 'public'::regnamespace and to_regclass(format('zamil_beta.%I', t.relname)) is not null
      and not exists (select 1 from pg_catalog.pg_constraint x where x.conname = c.conname and x.conrelid = to_regclass(format('zamil_beta.%I', t.relname)))
  loop
    execute format('alter table zamil_beta.%I add constraint %I %s', r.relname, r.conname, replace(r.def, 'public.', 'zamil_beta.'));
  end loop;

  for r in select p.oid from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'zamil\_%' and p.proname not like 'zamil\_beta\_%' loop
    d := pg_get_functiondef(r.oid);
    d := replace(replace(d, 'public.zamil_', 'zamil_beta.zamil_'), 'public.agent_runs', 'zamil_beta.agent_runs');
    d := replace(d, '''zamil_media_secret''', '''zamil_beta_secret''');
    d := replace(d, '''https://zamil-two.vercel.app/api/tasks/tick''',
      '''https://'' || coalesce((select value #>> ''{}'' from zamil_beta.zamil_pi_kv where key = ''beta:host''), ''zamil-beta.vercel.app'') || ''/api/tasks/tick''');
    execute d;
    fns := fns + 1;
  end loop;

  if not exists (select 1 from pg_catalog.pg_trigger where tgname = 'zamil_account_returns' and tgrelid = 'zamil_beta.zamil_pi_users'::regclass) then
    create trigger zamil_account_returns before insert on zamil_beta.zamil_pi_users for each row execute function zamil_beta.zamil_account_returns();
  end if;

  -- The whole point: no copied function may name anything of the Pi edition.
  select string_agg(p.proname, ', ') into bad from pg_catalog.pg_proc p
    where p.pronamespace = 'zamil_beta'::regnamespace and p.proname like 'zamil\_%' and p.prosrc ~ '(public\.|zamil-two|zamil_media_secret'')';
  if bad is not null then raise exception 'these still name the Pi edition: %', bad; end if;

  revoke all on all functions in schema zamil_beta from public, anon, authenticated;
  revoke all on all tables in schema zamil_beta from public, anon, authenticated;
  return format('%s tables, %s columns, %s functions', tables, cols, fns);
end $f$;

select zamil_beta.sync();

-- People who test: made by the owner, one spending limit each.
create table if not exists zamil_beta.accounts (
  uid text primary key,
  login text not null unique check (login ~ '^[a-z0-9][a-z0-9_.-]{2,29}$'),
  hash text not null,
  -- The first password is temporary.
  must_change boolean not null default true,
  owner boolean not null default false,
  disabled boolean not null default false,
  expires_at timestamptz,
  limit_micros bigint not null default 5000000 check (limit_micros >= 0),
  models text[] not null default '{haiku}',
  hide_names boolean not null default false,
  note text not null default '',
  -- Sign-ins from before this moment no longer count.
  sessions_from timestamptz not null default now(),
  last_login timestamptz,
  created_at timestamptz not null default now()
);
alter table zamil_beta.accounts enable row level security;
revoke all on zamil_beta.accounts from public, anon, authenticated;

create or replace function zamil_beta.cost_of(p_uid text) returns bigint language sql stable set search_path to '' as $f$
  select coalesce(sum(micros), 0)::bigint from zamil_beta.zamil_spend where subject in (p_uid, 'img:' || p_uid, 'pack:' || p_uid);
$f$;

-- What one person may still do. stop says why not, or is null.
create or replace function zamil_beta.account_state(p_uid text) returns jsonb language plpgsql stable set search_path to '' as $f$
declare x zamil_beta.accounts; caps jsonb; spent bigint; today bigint; total bigint; day_cap bigint; all_cap bigint;
begin
  select * into x from zamil_beta.accounts where uid = p_uid;
  if not found then return jsonb_build_object('stop', 'none', 'limit', 0, 'spent', 0, 'models', '[]'::jsonb, 'hide', false); end if;
  select value into caps from zamil_beta.zamil_pi_kv where key = 'beta:caps';
  day_cap := coalesce((caps ->> 'daily')::bigint, 10000000);
  all_cap := coalesce((caps ->> 'total')::bigint, 100000000);
  spent := zamil_beta.cost_of(p_uid);
  select coalesce(sum(micros) filter (where day = (now() at time zone 'Africa/Cairo')::date), 0), coalesce(sum(micros), 0) into today, total from zamil_beta.zamil_spend;
  return jsonb_build_object('limit', x.limit_micros, 'spent', spent, 'models', to_jsonb(x.models), 'hide', x.hide_names,
    'stop', case when x.disabled then 'disabled' when x.expires_at <= now() then 'expired' when spent >= x.limit_micros then 'limit'
      when today >= day_cap then 'daily' when total >= all_cap then 'total' end,
    -- The most the next piece of work may cost.
    'room', greatest(least(x.limit_micros - spent, day_cap - today, all_cap - total), 0));
end $f$;

create or replace function zamil_beta.check_secret(p_secret text) returns void language plpgsql set search_path to '' as $f$
begin
  if p_secret is null or not exists (select 1 from vault.decrypted_secrets where name = 'zamil_beta_secret' and decrypted_secret = p_secret) then
    raise exception 'unauthorized';
  end if;
end $f$;

-- The three doors the server uses.
create or replace function public.zamil_beta_pi_call(p_secret text, p_action text, p_args jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $f$
begin
  -- No Pi here: no accounts made by signing in, and nothing is sold.
  if p_action in ('user_upsert', 'quote_create') or p_action like 'payment\_%' then raise exception 'not in this edition'; end if;
  if p_action = 'spend_status' then
    perform zamil_beta.check_secret(p_secret);
    return jsonb_build_object('tier', 'pro', 'd7', 0, 'd30', 0, 'today_all', 0, 'beta', zamil_beta.account_state(p_args ->> 'uid'));
  end if;
  return zamil_beta.zamil_pi_call(p_secret, p_action, p_args);
end $f$;

create or replace function public.zamil_beta_agent_call(p_secret text, p_action text, p_args jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare r jsonb;
begin
  -- Deleting an account would also erase what it spent; only the owner does it.
  if p_action = 'account_delete' then raise exception 'not in this edition'; end if;
  r := zamil_beta.zamil_agent_call(p_secret, p_action, p_args);
  if p_action = 'account_session' then
    return jsonb_build_object('revoked', coalesce((r ->> 'revoked')::boolean, false) or not exists (
      select 1 from zamil_beta.accounts x where x.uid = p_args ->> 'uid' and not x.disabled and (x.expires_at is null or x.expires_at > now())
        -- A few seconds of grace: the web server's clock may be a little behind.
        and to_timestamp((p_args ->> 'iat')::bigint) >= x.sessions_from - interval '5 seconds'));
  end if;
  return r;
end $f$;

create or replace function public.zamil_beta_call(p_secret text, p_action text, p_args jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare a jsonb := coalesce(p_args, '{}'::jsonb); v_uid text := a ->> 'uid'; x zamil_beta.accounts; v_day date := (now() at time zone 'Africa/Cairo')::date;
begin
  perform zamil_beta.check_secret(p_secret);

  if p_action = 'login_get' then
    return (select jsonb_build_object('uid', z.uid, 'login', z.login, 'hash', z.hash, 'must_change', z.must_change, 'disabled', z.disabled, 'expired', coalesce(z.expires_at <= now(), false))
      from zamil_beta.accounts z where z.login = lower(a ->> 'login'));

  elsif p_action = 'login_ok' then
    update zamil_beta.accounts set last_login = now() where uid = v_uid;
    return jsonb_build_object('ok', found);

  elsif p_action = 'password_set' then
    -- was: the hash the caller checked the old password against, so two changes can't cross.
    update zamil_beta.accounts set hash = a ->> 'hash', must_change = coalesce((a ->> 'must_change')::boolean, false), sessions_from = now()
      where uid = v_uid and (a ->> 'was' is null or hash = a ->> 'was');
    return jsonb_build_object('ok', found);

  elsif p_action = 'state' then
    return zamil_beta.account_state(v_uid);

  elsif p_action = 'accounts' then
    return jsonb_build_object(
      'caps', (select jsonb_build_object('daily', coalesce((c.v ->> 'daily')::bigint, 10000000), 'total', coalesce((c.v ->> 'total')::bigint, 100000000))
        from (select (select value from zamil_beta.zamil_pi_kv where key = 'beta:caps') v) c),
      'spent', (select jsonb_build_object('today', coalesce(sum(micros) filter (where day = v_day), 0), 'total', coalesce(sum(micros), 0)) from zamil_beta.zamil_spend),
      'accounts', coalesce((select jsonb_agg(jsonb_build_object('uid', z.uid, 'login', z.login, 'owner', z.owner, 'must_change', z.must_change, 'disabled', z.disabled, 'expires_at', z.expires_at,
          'limit', z.limit_micros, 'spent', zamil_beta.cost_of(z.uid), 'models', to_jsonb(z.models), 'hide', z.hide_names, 'note', z.note, 'last_login', z.last_login, 'created_at', z.created_at)
          order by z.owner desc, z.created_at desc) from zamil_beta.accounts z), '[]'::jsonb),
      'log', coalesce((select jsonb_agg(to_jsonb(l) order by l.at desc) from (select g.at, g.action, g.detail from zamil_beta.zamil_admin_log g where g.action like 'beta\_%' order by g.at desc limit 12) l), '[]'::jsonb));

  elsif p_action = 'account_create' then
    if (select count(*) from zamil_beta.accounts) >= 100 then return jsonb_build_object('ok', false, 'error', 'too_many'); end if;
    insert into zamil_beta.accounts (uid, login, hash, owner, limit_micros, models, hide_names, expires_at, note)
      values (v_uid, lower(a ->> 'login'), a ->> 'hash', coalesce((a ->> 'owner')::boolean, false), (a ->> 'limit')::bigint, array(select jsonb_array_elements_text(a -> 'models')),
        coalesce((a ->> 'hide')::boolean, false), (a ->> 'expires_at')::timestamptz, left(coalesce(a ->> 'note', ''), 200))
      on conflict do nothing;
    if not found then return jsonb_build_object('ok', false, 'error', 'taken'); end if;
    insert into zamil_beta.zamil_pi_users (uid, username, network, plan, plan_until, plan_started_at) values (v_uid, lower(a ->> 'login'), 'beta', 'pro', '2100-01-01', now());
    insert into zamil_beta.zamil_admin_log (action, uid, detail) values ('beta_created', v_uid, jsonb_build_object('login', lower(a ->> 'login')));
    return jsonb_build_object('ok', true);

  elsif p_action = 'account_update' then
    select * into x from zamil_beta.accounts where uid = v_uid for update;
    if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
    -- The owner can't lock themselves out.
    if x.owner then a := a - 'disabled' - 'expires_at'; end if;
    update zamil_beta.accounts set
      limit_micros = coalesce((a ->> 'limit')::bigint, limit_micros),
      models = case when a ? 'models' then array(select jsonb_array_elements_text(a -> 'models')) else models end,
      hide_names = coalesce((a ->> 'hide')::boolean, hide_names),
      expires_at = case when a ? 'expires_at' then (a ->> 'expires_at')::timestamptz else expires_at end,
      note = coalesce(left(a ->> 'note', 200), note),
      disabled = coalesce((a ->> 'disabled')::boolean, disabled),
      sessions_from = case when (a ->> 'disabled')::boolean then now() else sessions_from end
      where uid = v_uid;
    insert into zamil_beta.zamil_admin_log (action, uid, detail) values ('beta_changed', v_uid, jsonb_build_object('login', x.login) || (a - 'uid' - 'note'));
    return jsonb_build_object('ok', true);

  elsif p_action = 'account_reset' then
    update zamil_beta.accounts set hash = a ->> 'hash', must_change = true, sessions_from = now() where uid = v_uid returning * into x;
    if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
    insert into zamil_beta.zamil_admin_log (action, uid, detail) values ('beta_password', v_uid, jsonb_build_object('login', x.login));
    return jsonb_build_object('ok', true);

  elsif p_action = 'account_remove' then
    delete from zamil_beta.accounts where uid = v_uid and not owner returning * into x;
    if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
    -- What it cost still counts towards the totals.
    insert into zamil_beta.zamil_spend as s (subject, day, kind, micros, calls)
      select 'removed', day, kind, sum(micros), sum(calls) from zamil_beta.zamil_spend where subject in (v_uid, 'img:' || v_uid, 'pack:' || v_uid) group by day, kind
      on conflict (subject, day, kind) do update set micros = s.micros + excluded.micros, calls = s.calls + excluded.calls;
    perform zamil_beta.zamil_account_wipe(v_uid);
    insert into zamil_beta.zamil_admin_log (action, detail) values ('beta_removed', jsonb_build_object('login', x.login));
    return jsonb_build_object('ok', true);

  elsif p_action = 'caps' then
    insert into zamil_beta.zamil_pi_kv as k (key, value, updated_at) values ('beta:caps', jsonb_build_object('daily', (a ->> 'daily')::bigint, 'total', (a ->> 'total')::bigint), now())
      on conflict (key) do update set value = excluded.value, updated_at = now();
    insert into zamil_beta.zamil_admin_log (action, detail) values ('beta_caps', a);
    return jsonb_build_object('ok', true);
  end if;
  raise exception 'unknown action %', p_action;
end $f$;

-- For the edition's storage functions (they hold the service key).
create or replace function public.zamil_beta_store(p_action text, a jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $f$
begin
  if p_action = 'secret_ok' then
    return to_jsonb(exists (select 1 from vault.decrypted_secrets where name = 'zamil_beta_secret' and decrypted_secret = a ->> 'secret'));
  elsif p_action = 'media_put' then
    insert into zamil_beta.media (id, kind, path, mime, bytes, original_bytes, expires_at)
      values (a ->> 'id', a ->> 'kind', a ->> 'path', a ->> 'mime', (a ->> 'bytes')::integer, (a ->> 'original_bytes')::integer, (a ->> 'expires_at')::timestamptz)
      on conflict (id) do update set path = excluded.path, mime = excluded.mime, bytes = excluded.bytes, original_bytes = excluded.original_bytes, expires_at = excluded.expires_at;
  elsif p_action = 'media_old' then
    -- Expired files, and the oldest ones beyond the space this edition may use.
    return coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'path', m.path)) from (
      select id, path from (select id, path, expires_at, sum(bytes) over (order by created_at desc, id) as upto from zamil_beta.media) y
        where expires_at < now() or upto > (a ->> 'max')::bigint limit 500) m), '[]'::jsonb);
  elsif p_action = 'media_gone' then
    delete from zamil_beta.media where id in (select jsonb_array_elements_text(a -> 'ids'));
  elsif p_action = 'share_put' then
    insert into zamil_beta.shares (id, title, payload, bytes, expires_at) values (a ->> 'id', a ->> 'title', a -> 'payload', (a ->> 'bytes')::integer, (a ->> 'expires_at')::timestamptz);
  elsif p_action = 'share_get' then
    return (select jsonb_build_object('title', title, 'payload', payload, 'created_at', created_at, 'expires_at', expires_at) from zamil_beta.shares where id = a ->> 'id' and expires_at > now());
  elsif p_action = 'share_old' then
    delete from zamil_beta.shares where expires_at < now();
  elsif p_action = 'run_put' then
    insert into zamil_beta.agent_runs (model, escalated, escalation_reason, steps, prompt_tokens, cached_tokens, completion_tokens, reasoning_tokens, duration_ms, tools, tool_errors, images, files, error_code)
      select r.model, r.escalated, r.escalation_reason, r.steps, r.prompt_tokens, r.cached_tokens, r.completion_tokens, r.reasoning_tokens, r.duration_ms, r.tools, r.tool_errors, r.images, r.files, r.error_code
      from jsonb_populate_record(null::zamil_beta.agent_runs, a) r;
  else raise exception 'unknown action %', p_action;
  end if;
  return '{"ok":true}'::jsonb;
end $f$;

revoke all on all functions in schema zamil_beta from public, anon, authenticated;
revoke all on function public.zamil_beta_pi_call(text, text, jsonb), public.zamil_beta_agent_call(text, text, jsonb), public.zamil_beta_call(text, text, jsonb), public.zamil_beta_store(text, jsonb) from public, anon, authenticated;
grant execute on function public.zamil_beta_pi_call(text, text, jsonb), public.zamil_beta_agent_call(text, text, jsonb), public.zamil_beta_call(text, text, jsonb) to anon;
grant execute on function public.zamil_beta_store(text, jsonb) to service_role;

-- Files: private, apart from the Pi edition's.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  select 'zamil-beta-media', 'zamil-beta-media', false, 26214400, allowed_mime_types from storage.buckets where id = 'zamil-media' on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit) values ('zamil-beta-uploads', 'zamil-beta-uploads', false, 41943040) on conflict (id) do nothing;

select cron.schedule('zamil-agent-tick-beta', '* * * * *', 'select zamil_beta.zamil_agent_tick()');
select cron.schedule('zamil-beta-media-cleanup', '27 3 * * *', $c$ select net.http_post(url := 'https://xncapmzlwuisupkjlftb.supabase.co/functions/v1/zamil-beta-media?action=cleanup',
  headers := jsonb_build_object('Content-Type', 'application/json', 'x-zamil-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'zamil_beta_secret')), body := '{}'::jsonb, timeout_milliseconds := 60000) $c$);
