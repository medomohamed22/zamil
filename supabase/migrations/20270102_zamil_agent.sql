-- Background tasks, schedules, reminders, the user's own skills and search over
-- their synced chats. Reached only through zamil_agent_call (server secret).
create table if not exists public.zamil_schedules (
  id text primary key,
  uid text not null,
  kind text not null check (kind in ('task', 'reminder')),
  title text not null,
  prompt text not null,
  input jsonb not null default '{}'::jsonb,
  hhmm time,
  days smallint[] not null default '{0,1,2,3,4,5,6}',
  tz text not null default 'Africa/Cairo',
  once_at timestamptz,
  next_run timestamptz,
  last_run timestamptz,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists zamil_schedules_due on public.zamil_schedules (next_run) where enabled;
create index if not exists zamil_schedules_uid on public.zamil_schedules (uid);

create table if not exists public.zamil_tasks (
  id text primary key,
  uid text not null,
  schedule_id text references public.zamil_schedules (id) on delete set null,
  kind text not null default 'task' check (kind in ('task', 'reminder')),
  title text not null,
  input jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed', 'stopped')),
  steps jsonb not null default '[]'::jsonb,
  state jsonb,
  result jsonb,
  error text,
  micros bigint not null default 0,
  attempts integer not null default 0,
  run_token text,
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists zamil_tasks_uid on public.zamil_tasks (uid, created_at desc);
create index if not exists zamil_tasks_open on public.zamil_tasks (lease_until) where status in ('queued', 'running');

create table if not exists public.zamil_user_skills (
  uid text not null,
  name text not null,
  description text not null,
  body text not null,
  updated_at timestamptz not null default now(),
  primary key (uid, name)
);

alter table public.zamil_schedules enable row level security;
alter table public.zamil_tasks enable row level security;
alter table public.zamil_user_skills enable row level security;
revoke all on public.zamil_schedules, public.zamil_tasks, public.zamil_user_skills from anon, authenticated;

-- Next time a weekly schedule is due, in the user's own time zone (0 = Sunday).
create or replace function public.zamil_next_run(p_hhmm time, p_days smallint[], p_tz text, p_after timestamptz)
returns timestamptz language sql stable set search_path to '' as $f$
  select min(c.at) from (
    select ((((p_after at time zone p_tz)::date + i) + p_hhmm) at time zone p_tz) as at,
           extract(dow from (p_after at time zone p_tz)::date + i)::smallint as dow
    from generate_series(0, 8) i) c
  where c.at > p_after and c.dow = any (p_days);
$f$;

-- Arabic-friendly text for searching: no diacritics, one form of alef, yeh and teh marbuta.
create or replace function public.zamil_norm(t text) returns text language sql immutable set search_path to '' as $f$
  select translate(regexp_replace(lower(coalesce(t, '')), '[\u064B-\u0652\u0640]', '', 'g'), 'أإآٱىةؤئ', 'اااايهوي');
$f$;

create or replace function public.zamil_agent_call(p_secret text, p_action text, p_args jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  a jsonb := coalesce(p_args, '{}'::jsonb);
  v_uid text := a ->> 'uid';
  v_id text := a ->> 'id';
  t public.zamil_tasks;
  s public.zamil_schedules;
  n integer := 0;
  words text[];
  v_next timestamptz;
begin
  if p_secret is null or not exists (
    select 1 from vault.decrypted_secrets where name = 'zamil_media_secret' and decrypted_secret = p_secret
  ) then
    raise exception 'unauthorized';
  end if;

  if p_action = 'task_create' then
    perform pg_advisory_xact_lock(hashtext('zamil_task:' || v_uid));
    select count(*) into n from public.zamil_tasks where uid = v_uid and status in ('queued', 'running');
    if n >= 3 then return jsonb_build_object('ok', false, 'error', 'too_many'); end if;
    insert into public.zamil_tasks (id, uid, title, input) values (v_id, v_uid, left(a ->> 'title', 120), a -> 'input');
    return jsonb_build_object('ok', true);

  elsif p_action = 'task_get' then
    return (select jsonb_build_object('id', x.id, 'title', x.title, 'kind', x.kind, 'status', x.status, 'steps', x.steps, 'result', x.result,
        'error', x.error, 'created_at', x.created_at, 'finished_at', x.finished_at)
      from public.zamil_tasks x where x.id = v_id and x.uid = v_uid);

  elsif p_action = 'overview' then
    return jsonb_build_object(
      'tasks', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'kind', x.kind, 'status', x.status, 'error', x.error,
          'schedule_id', x.schedule_id, 'created_at', x.created_at, 'finished_at', x.finished_at) order by x.created_at desc)
        from (select * from public.zamil_tasks where uid = v_uid order by created_at desc limit 40) x), '[]'::jsonb),
      'schedules', coalesce((select jsonb_agg(to_jsonb(x) - 'uid' - 'input' order by x.created_at desc) from public.zamil_schedules x where x.uid = v_uid), '[]'::jsonb),
      'skills', coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'description', x.description, 'body', x.body) order by x.updated_at desc)
        from public.zamil_user_skills x where x.uid = v_uid), '[]'::jsonb));

  elsif p_action = 'task_stop' then
    update public.zamil_tasks set status = 'stopped', state = null, run_token = null, finished_at = now(), updated_at = now()
      where id = v_id and uid = v_uid and status in ('queued', 'running');
    return jsonb_build_object('ok', found);

  elsif p_action = 'task_delete' then
    delete from public.zamil_tasks where id = v_id and uid = v_uid;
    return jsonb_build_object('ok', found);

  elsif p_action = 'task_claim' then
    -- One runner at a time: queued work, or work whose runner died (it renews its 90 s lease every 15 s).
    select * into t from public.zamil_tasks
      where (v_id is null or id = v_id) and (status = 'queued' or (status = 'running' and lease_until < now()))
      order by updated_at limit 1 for update skip locked;
    if not found then return null; end if;
    if t.attempts >= 12 then
      update public.zamil_tasks set status = 'failed', error = 'too_long', state = null, finished_at = now(), updated_at = now() where id = t.id;
      return jsonb_build_object('gave_up', true);
    end if;
    update public.zamil_tasks set status = 'running', attempts = attempts + 1, run_token = gen_random_uuid()::text,
      lease_until = now() + interval '90 seconds', updated_at = now() where id = t.id returning * into t;
    return to_jsonb(t) || jsonb_build_object('username', (select username from public.zamil_pi_users where uid = t.uid),
      'tier', (select public.zamil_pi_tier(u) from public.zamil_pi_users u where u.uid = t.uid));

  elsif p_action = 'task_save' then
    -- Only the current runner may write; false = stopped or taken over.
    update public.zamil_tasks set
      status = coalesce(a ->> 'status', status),
      steps = coalesce(a -> 'steps', steps),
      state = case when coalesce(a ->> 'status', status) in ('done', 'failed') then null else coalesce(a -> 'state', state) end,
      result = coalesce(a -> 'result', result),
      error = coalesce(a ->> 'error', error),
      micros = micros + coalesce((a ->> 'micros')::bigint, 0),
      lease_until = case when a ->> 'status' = 'queued' then null else now() + interval '90 seconds' end,
      finished_at = case when a ->> 'status' in ('done', 'failed') then now() else finished_at end,
      updated_at = now()
    where id = v_id and run_token = a ->> 'token' and status = 'running';
    return jsonb_build_object('ok', found);

  elsif p_action = 'schedule_put' then
    perform pg_advisory_xact_lock(hashtext('zamil_sched:' || v_uid));
    select count(*) into n from public.zamil_schedules where uid = v_uid and enabled and kind = a ->> 'kind' and id <> v_id;
    if n >= coalesce((a ->> 'max')::integer, 0) then return jsonb_build_object('ok', false, 'error', 'limit', 'max', (a ->> 'max')::integer); end if;
    v_next := case when a ->> 'once_at' is not null then (a ->> 'once_at')::timestamptz
      else public.zamil_next_run((a ->> 'hhmm')::time, (select array_agg(d::smallint) from jsonb_array_elements_text(a -> 'days') d), a ->> 'tz', now()) end;
    if v_next is null or v_next < now() - interval '2 minutes' then return jsonb_build_object('ok', false, 'error', 'past'); end if;
    insert into public.zamil_schedules (id, uid, kind, title, prompt, input, hhmm, days, tz, once_at, next_run)
      values (v_id, v_uid, a ->> 'kind', left(a ->> 'title', 120), left(a ->> 'prompt', 4000), coalesce(a -> 'input', '{}'::jsonb), (a ->> 'hhmm')::time,
        coalesce((select array_agg(d::smallint) from jsonb_array_elements_text(a -> 'days') d), '{0,1,2,3,4,5,6}'), a ->> 'tz', (a ->> 'once_at')::timestamptz, v_next);
    return jsonb_build_object('ok', true, 'next_run', v_next);

  elsif p_action = 'schedule_toggle' then
    select * into s from public.zamil_schedules where id = v_id and uid = v_uid for update;
    if not found then return jsonb_build_object('ok', false); end if;
    if (a ->> 'enabled')::boolean then
      select count(*) into n from public.zamil_schedules where uid = v_uid and enabled and kind = s.kind and id <> v_id;
      if n >= coalesce((a ->> 'max')::integer, 0) then return jsonb_build_object('ok', false, 'error', 'limit', 'max', (a ->> 'max')::integer); end if;
      if s.once_at is not null and s.once_at < now() then return jsonb_build_object('ok', false, 'error', 'past'); end if;
    end if;
    update public.zamil_schedules set enabled = (a ->> 'enabled')::boolean,
      next_run = coalesce(once_at, public.zamil_next_run(hhmm, days, tz, now())) where id = v_id;
    return jsonb_build_object('ok', true);

  elsif p_action = 'schedule_delete' then
    delete from public.zamil_schedules where id = v_id and uid = v_uid;
    return jsonb_build_object('ok', found);

  elsif p_action = 'tick' then
    -- Due schedules become queued tasks (once each, even with two ticks at a time).
    for s in select * from public.zamil_schedules where enabled and next_run <= now() order by next_run limit 50 for update skip locked loop
      insert into public.zamil_tasks (id, uid, schedule_id, kind, title, input)
        values ('tsk_' || replace(gen_random_uuid()::text, '-', ''), s.uid, s.id, s.kind, s.title, s.input || jsonb_build_object('prompt', s.prompt, 'tz', s.tz, 'scheduled', true));
      update public.zamil_schedules set last_run = now(), enabled = s.once_at is null,
        next_run = case when s.once_at is null then public.zamil_next_run(s.hhmm, s.days, s.tz, now()) end where id = s.id;
      n := n + 1;
    end loop;
    return jsonb_build_object('started', n);

  elsif p_action = 'skill_put' then
    select count(*) into n from public.zamil_user_skills where uid = v_uid and name <> a ->> 'name';
    if n >= 30 then return jsonb_build_object('ok', false, 'error', 'limit', 'max', 30); end if;
    insert into public.zamil_user_skills (uid, name, description, body) values (v_uid, left(a ->> 'name', 60), left(a ->> 'description', 240), left(a ->> 'body', 8000))
      on conflict (uid, name) do update set description = excluded.description, body = excluded.body, updated_at = now();
    return jsonb_build_object('ok', true);

  elsif p_action = 'skill_delete' then
    delete from public.zamil_user_skills where uid = v_uid and name = a ->> 'name';
    return jsonb_build_object('ok', found);

  elsif p_action = 'skills' then
    return coalesce((select jsonb_agg(jsonb_build_object('name', name, 'description', description, 'body', body) order by name) from public.zamil_user_skills where uid = v_uid), '[]'::jsonb);

  elsif p_action = 'chat_search' then
    -- Messages of this user's synced chats, scored by how many of the words they contain.
    select array_agg(distinct w) into words from regexp_split_to_table(public.zamil_norm(a ->> 'q'), '[^[:alnum:]\u0600-\u06FF]+') w where length(w) >= 2;
    if words is null then return '[]'::jsonb; end if;
    return coalesce((select jsonb_agg(jsonb_build_object('chat', h.title, 'chat_id', h.chat_id, 'at', h.at, 'role', h.role, 'text', h.txt) order by h.score desc, h.at desc)
      from (
        select c.data ->> 'title' as title, c.chat_id, (m ->> 'createdAt')::numeric as at, m ->> 'role' as role,
          substring(m ->> 'text' from greatest(1, coalesce((select min(nullif(position(w in public.zamil_norm(m ->> 'text')), 0)) from unnest(words) w), 1) - 250) for 900) as txt,
          (select count(*) from unnest(words) w where position(w in public.zamil_norm(m ->> 'text')) > 0) * 2
            + (select count(*) from unnest(words) w where position(w in public.zamil_norm(c.data ->> 'title')) > 0) as score
        from public.zamil_pi_chats c, jsonb_array_elements(c.data -> 'messages') m
        where c.uid = v_uid and c.chat_id <> coalesce(a ->> 'not_chat', '') and length(coalesce(m ->> 'text', '')) > 0
          and (a ->> 'since' is null or c.updated_at >= (a ->> 'since')::bigint)
        order by score desc, at desc limit 10) h
      where h.score >= least(2, array_length(words, 1) * 2)), '[]'::jsonb);

  elsif p_action = 'cleanup' then
    delete from public.zamil_tasks where created_at < now() - interval '30 days';
    delete from public.zamil_schedules where not enabled and once_at is not null and once_at < now() - interval '30 days';
    delete from public.zamil_pi_kv where (key like 'app:%' and updated_at < now() - interval '30 days') or (key like 'ct:%' and updated_at < now() - interval '1 hour');
    return jsonb_build_object('ok', true);
  end if;
  raise exception 'unknown action %', p_action;
end $function$;
revoke all on function public.zamil_agent_call(text, text, jsonb) from public;
grant execute on function public.zamil_agent_call(text, text, jsonb) to anon, authenticated;

-- Every minute: when something is due, wake the server with a short-lived signature.
create or replace function public.zamil_agent_tick() returns void language plpgsql security definer set search_path to '' as $f$
declare ts text := extract(epoch from now())::bigint::text; k text;
begin
  if not exists (select 1 from public.zamil_schedules where enabled and next_run <= now())
     and not exists (select 1 from public.zamil_tasks where (status = 'queued' and updated_at < now() - interval '5 seconds') or (status = 'running' and lease_until < now()))
  then return; end if;
  select decrypted_secret into k from vault.decrypted_secrets where name = 'zamil_media_secret';
  perform net.http_post(
    url := 'https://zamil-two.vercel.app/api/tasks/tick',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-zamil-ts', ts,
      'x-zamil-sig', encode(extensions.hmac('tick:' || ts, k, 'sha256'), 'hex')),
    timeout_milliseconds := 8000);
end $f$;
revoke all on function public.zamil_agent_tick() from public, anon, authenticated;
revoke all on function public.zamil_next_run(time, smallint[], text, timestamptz) from public, anon, authenticated;
revoke all on function public.zamil_norm(text) from public, anon, authenticated;

select cron.schedule('zamil-agent-tick', '* * * * *', 'select public.zamil_agent_tick()');
-- pg_cron keeps a row per run; keep only our last day.
select cron.schedule('zamil-agent-tick-log', '25 3 * * *', $c$delete from cron.job_run_details d using cron.job j where j.jobid = d.jobid and j.jobname like 'zamil-agent-tick%' and d.end_time < now() - interval '1 day'$c$);
