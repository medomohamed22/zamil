-- The owner's page: one user at a time, from daily totals that already exist (no content of messages or files).

-- When something last happened, and a last_seen_at that means "last activity", not "last sign-in".
alter table public.zamil_events add column if not exists last_at timestamptz;
create or replace function public.zamil_track(p_uid text, p_events jsonb)
returns void language sql security definer set search_path to '' as $$
  insert into public.zamil_events as t (uid, day, event, n, last_at)
  select p_uid, (now() at time zone 'Africa/Cairo')::date, e.x, count(*), now()
  from jsonb_array_elements_text(p_events) e(x)
  where p_uid is not null and e.x ~ '^[a-z_]{2,40}$'
  group by e.x
  on conflict (uid, day, event) do update set n = t.n + excluded.n, last_at = now();
  -- At most one write in five minutes per person.
  update public.zamil_pi_users set last_seen_at = now() where uid = p_uid and last_seen_at < now() - interval '5 minutes';
$$;

create index if not exists zamil_pi_users_seen on public.zamil_pi_users (last_seen_at desc);
create index if not exists zamil_pi_users_new on public.zamil_pi_users (created_at desc);

alter table public.zamil_usage drop constraint if exists zamil_usage_kind_check;
alter table public.zamil_usage add constraint zamil_usage_kind_check
  check (kind in ('message', 'image', 'video', 'code', 'smart', 'app', 'stash', 'search', 'deep', 'trial', 'pack'));

-- Trial messages and messages from a pack are counted by day too (they never reached zamil_usage).
create or replace function public.zamil_usage_note(p_uid text, p_kind text)
returns void language sql security definer set search_path to '' as $$
  insert into public.zamil_usage as t (subject, day, kind, used) values ('pi:' || p_uid, (now() at time zone 'Africa/Cairo')::date, p_kind, 1)
    on conflict (subject, day, kind) do update set used = t.used + 1;
$$;
create or replace function public.zamil_pack_take(p_uid text)
returns integer language plpgsql security definer set search_path to '' as $$
declare v_left integer;
begin
  update public.zamil_pi_users set extra_messages = extra_messages - 1
    where uid = p_uid and extra_messages > 0 and extra_messages_until > now()
    returning extra_messages into v_left;
  if v_left is not null then perform public.zamil_usage_note(p_uid, 'pack'); end if;
  return v_left;
end $$;
revoke all on function public.zamil_usage_note(text, text) from public, anon, authenticated;
revoke all on function public.zamil_pack_take(text) from public, anon, authenticated;

do $do$
declare
  d text := pg_get_functiondef('public.zamil_pi_call(text, text, jsonb)'::regprocedure);
  o text := d;
begin
  if position('zamil_usage_note' in d) = 0 then
    d := replace(d, $a$      return jsonb_build_object('ok', true, 'used', v_count, 'limit', v_limit, 'tier', 'free', 'trial', true);$a$,
      $b$      perform public.zamil_usage_note(v_uid, 'trial');
      return jsonb_build_object('ok', true, 'used', v_count, 'limit', v_limit, 'tier', 'free', 'trial', true);$b$);
    if d = o then raise exception 'chat_gate trial not found'; end if;
    execute d;
  end if;
end $do$;

-- Pictures from an image pack have their own ledger line ('img:' || uid), so they don't use up the pass.
do $do$
declare
  d text := pg_get_functiondef('public.zamil_account_wipe(text)'::regprocedure);
  o text := d;
begin
  if position('img:' in d) > 0 then return; end if;
  d := replace(d, $a$in (p_uid, 'pack:' || p_uid)$a$, $b$in (p_uid, 'pack:' || p_uid, 'img:' || p_uid)$b$);
  if d = o then raise exception 'account_wipe not found'; end if;
  execute d;
end $do$;

-- What was already used before this change, on the day it was last used.
insert into public.zamil_usage (subject, day, kind, used)
  select 'pi:' || uid, (last_seen_at at time zone 'Africa/Cairo')::date, 'trial', free_used from public.zamil_pi_users where free_used > 0
  on conflict do nothing;

create or replace function public.zamil_admin_users(p_action text, a jsonb)
returns jsonb language plpgsql stable set search_path to '' as $fn$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_since date := v_today - 29;
  v_q text := lower(btrim(left(coalesce(a ->> 'q', ''), 60), ' @'));
  v_sort text := coalesce(a ->> 'sort', 'last');
  v_filter text := coalesce(a ->> 'filter', 'all');
  v_limit integer := least(greatest(coalesce((a ->> 'limit')::integer, 25), 1), 50);
  v_offset integer := least(greatest(coalesce((a ->> 'offset')::integer, 0), 0), 100000);
  v_uid text := a ->> 'uid';
  u public.zamil_pi_users;
begin
  if p_action = 'admin_users' then
    return (
      with base as (
        select b.uid, b.created_at, b.last_seen_at from public.zamil_pi_users b
        where (v_q = '' or position(v_q in lower(coalesce(b.username, ''))) > 0 or b.uid = v_q)
          and case v_filter
            when 'pass' then b.plan <> 'free' and b.plan_until > now()
            when 'paid' then exists (select 1 from public.zamil_pi_payments p where p.uid = b.uid and p.status = 'completed')
            when 'free' then not (b.plan <> 'free' and b.plan_until > now())
            when 'active' then b.last_seen_at > now() - interval '7 days'
            else true end
      ), cost as (
        -- Read only when the list is sorted by cost.
        select regexp_replace(s.subject, '^(pack|img):', '') uid, sum(s.micros) m from public.zamil_spend s
        where v_sort = 'cost' and s.day >= v_since group by 1
      ), page as (
        select b.uid, row_number() over (order by case when v_sort = 'cost' then coalesce(c.m, 0) end desc, case when v_sort = 'new' then b.created_at else b.last_seen_at end desc, b.uid) rn
        from base b left join cost c on c.uid = b.uid
        order by rn limit v_limit offset v_offset
      )
      select jsonb_build_object('total', (select count(*) from base), 'users', coalesce((
        select jsonb_agg(jsonb_build_object('uid', x.uid, 'username', x.username, 'tier', public.zamil_pi_tier(x), 'plan_until', x.plan_until,
            'created_at', x.created_at, 'last_seen_at', x.last_seen_at, 'messages', coalesce(z.n, 0), 'images', coalesce(s.img, 0), 'micros', coalesce(s.m, 0),
            'payments', coalesce(y.n, 0), 'paid_pi', coalesce(y.pi, 0)) order by page.rn)
        from page join public.zamil_pi_users x on x.uid = page.uid
        left join lateral (select sum(used) n from public.zamil_usage where subject = 'pi:' || x.uid and day >= v_since and kind in ('message', 'trial', 'pack')) z on true
        left join lateral (select sum(micros) m, sum(calls) filter (where kind = 'image') img from public.zamil_spend
          where subject in (x.uid, 'pack:' || x.uid, 'img:' || x.uid) and day >= v_since) s on true
        left join lateral (select count(*) n, sum(amount_pi) pi from public.zamil_pi_payments where uid = x.uid and status = 'completed') y on true), '[]'::jsonb)));
  end if;

  if p_action = 'admin_user' then
    select * into u from public.zamil_pi_users where uid = v_uid;
    if not found then return null; end if;
    return jsonb_build_object(
      'user', public.zamil_pi_user_json(u) || jsonb_build_object('network', u.network, 'created_at', u.created_at, 'last_seen_at', u.last_seen_at, 'free_used', u.free_used, 'plan_started_at', u.plan_started_at),
      'paid', (select jsonb_build_object('n', count(*), 'pi', coalesce(sum(p.amount_pi), 0), 'usd', coalesce(sum(q.usd), 0))
        from public.zamil_pi_payments p left join public.zamil_pi_quotes q on q.id = p.quote_id where p.uid = v_uid and p.status = 'completed'),
      -- By kind of work: the last 30 days, and all that is kept (120 days).
      'costs', coalesce((select jsonb_agg(to_jsonb(t) order by t.micros desc) from (
        select split_part(s.kind, ':', 1) kind, coalesce(sum(s.micros) filter (where s.day >= v_since), 0) micros, coalesce(sum(s.calls) filter (where s.day >= v_since), 0) calls, sum(s.micros) all_micros
        from public.zamil_spend s where s.subject in (v_uid, 'pack:' || v_uid, 'img:' || v_uid) group by 1) t), '[]'::jsonb),
      'days', coalesce((select jsonb_agg(to_jsonb(t) order by t.day desc) from (
        select d.day, sum(d.messages) messages, sum(d.images) images, sum(d.searches) searches, sum(d.apps) apps, sum(d.micros) micros from (
          select z.day, case when z.kind in ('message', 'trial', 'pack') then z.used else 0 end messages, 0 images, 0 searches, case when z.kind = 'app' then z.used else 0 end apps, 0::bigint micros
            from public.zamil_usage z where z.subject = 'pi:' || v_uid and z.day >= v_since
          union all
          select s.day, 0, case when s.kind = 'image' then s.calls else 0 end, case when s.kind like 'search:%' then s.calls else 0 end, 0, s.micros
            from public.zamil_spend s where s.subject in (v_uid, 'pack:' || v_uid, 'img:' || v_uid) and s.day >= v_since) d
        group by d.day) t), '[]'::jsonb),
      'events', coalesce((select jsonb_agg(to_jsonb(t) order by t.n desc) from (
        select e.event, sum(e.n) n, max(e.day) as day, max(e.last_at) last_at from public.zamil_events e where e.uid = v_uid and e.day >= v_since group by e.event) t), '[]'::jsonb),
      'has', jsonb_build_object(
        'chats', (select count(*) from public.zamil_pi_chats where uid = v_uid),
        'files', (select count(*) from public.zamil_files where uid = v_uid),
        'assistants', (select count(*) from public.zamil_assistants where uid = v_uid),
        'schedules', (select count(*) from public.zamil_schedules where uid = v_uid and enabled),
        'pages', (select count(*) from public.zamil_pages where uid = v_uid),
        'skills', (select count(*) from public.zamil_user_skills where uid = v_uid)),
      -- What happened, with its exact time. Kinds and amounts only: no titles, names or text.
      'timeline', coalesce((select jsonb_agg(to_jsonb(t) order by t.at desc) from (
        select * from (
          select u.created_at at, 'signup' what, null::text item, null::text status, null::numeric pi, null::numeric usd, null::bigint micros
          union all (select coalesce(p.completed_at, p.created_at), 'payment', p.item, p.status, p.amount_pi, q.usd, null
            from public.zamil_pi_payments p left join public.zamil_pi_quotes q on q.id = p.quote_id where p.uid = v_uid order by p.created_at desc limit 20)
          union all (select k.created_at, 'task', k.kind, k.status, null, null, k.micros from public.zamil_tasks k where k.uid = v_uid order by k.created_at desc limit 20)
          union all (select m.at, 'made', m.kind, null, null, null, null from public.zamil_made m where m.uid = v_uid order by m.at desc limit 20)
          union all (select f.created_at, 'file', null, null, null, null, null from public.zamil_files f where f.uid = v_uid order by f.created_at desc limit 10)
          union all (select g.created_at, 'page', null, null, null, null, null from public.zamil_pages g where g.uid = v_uid order by g.created_at desc limit 10)
          union all (select e.last_at, 'event', e.event, null, null, null, null from public.zamil_events e where e.uid = v_uid and e.day >= v_today - 13 and e.last_at is not null order by e.last_at desc limit 30)
        ) all_of order by at desc limit 50) t), '[]'::jsonb));
  end if;
  raise exception 'unknown action %', p_action;
end $fn$;
revoke all on function public.zamil_admin_users(text, jsonb) from public, anon, authenticated;

do $do$
declare
  d text := pg_get_functiondef('public.zamil_agent_call(text, text, jsonb)'::regprocedure);
  o text := d;
begin
  if position('zamil_admin_users' in d) > 0 then return; end if;
  d := replace(d, $a$  elsif left(p_action, 6) = 'guard_' then$a$, $b$  elsif p_action in ('admin_users', 'admin_user') then
    return public.zamil_admin_users(p_action, a);

  elsif left(p_action, 6) = 'guard_' then$b$);
  if d = o then raise exception 'guard_ not found'; end if;
  execute d;
end $do$;

-- The totals: cost, pictures and searches come from the spending ledger (what was really paid), not from an estimate.
create or replace function public.zamil_pi_admin_stats()
returns jsonb language sql stable security definer set search_path to '' as $function$
  with today as (select (now() at time zone 'Africa/Cairo')::date d),
  usage_pi as (select * from public.zamil_usage where subject like 'pi:%' and day >= (select d from today) - 13),
  use_day as (select day, count(distinct subject) active, sum(used) filter (where kind in ('message', 'trial', 'pack')) messages from usage_pi group by day),
  cost_day as (select day, sum(micros) micros, sum(calls) filter (where kind = 'image') images, sum(calls) filter (where kind like 'search:%') searches
    from public.zamil_spend where day >= (select d from today) - 13 group by day),
  new_day as (select (created_at at time zone 'Africa/Cairo')::date as day, count(*) n from public.zamil_pi_users where created_at >= now() - interval '15 days' group by 1),
  pays as (select p.*, q.usd from public.zamil_pi_payments p left join public.zamil_pi_quotes q on q.id = p.quote_id where p.status = 'completed')
  select jsonb_build_object(
    'generated_at', now(),
    'users', jsonb_build_object(
      'total', (select count(*) from public.zamil_pi_users),
      'new_today', coalesce((select n from new_day where day = (select d from today)), 0),
      'new_7d', (select count(*) from public.zamil_pi_users where created_at >= now() - interval '7 days'),
      'active_today', (select count(*) from public.zamil_pi_users where (last_seen_at at time zone 'Africa/Cairo')::date = (select d from today)),
      'active_7d', (select count(*) from public.zamil_pi_users where last_seen_at >= now() - interval '7 days'),
      'with_notifications', (select count(*) from public.zamil_pi_users where notify)
    ),
    'tiers', (select coalesce(jsonb_object_agg(tier, n), '{}'::jsonb) from (
      select public.zamil_pi_tier(u) tier, count(*) n from public.zamil_pi_users u group by 1) t),
    'usage_today', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (
      select kind, sum(used) n from usage_pi where day = (select d from today) group by kind) t),
    'payments', jsonb_build_object(
      'completed_30d', (select count(*) from pays where completed_at >= now() - interval '30 days'),
      'pi_30d', (select coalesce(sum(amount_pi), 0) from pays where completed_at >= now() - interval '30 days'),
      'usd_30d', (select coalesce(sum(usd), 0) from pays where completed_at >= now() - interval '30 days'),
      'completed_all', (select count(*) from pays),
      'pi_all', (select coalesce(sum(amount_pi), 0) from pays),
      'recent', (select coalesce(jsonb_agg(r order by r.ts desc), '[]'::jsonb) from (
        select coalesce(u.username, '?') username, p.uid, p.item, p.amount_pi, p.status, p.network, coalesce(p.completed_at, p.created_at) as ts
        from public.zamil_pi_payments p left join public.zamil_pi_users u on u.uid = p.uid
        order by coalesce(p.completed_at, p.created_at) desc limit 12) r)
    ),
    'micros_30d', (select coalesce(sum(micros), 0) from public.zamil_spend where day >= (select d from today) - 29),
    'daily', (select jsonb_agg(jsonb_build_object('day', g.day::date, 'new_users', coalesce(n.n, 0), 'active', coalesce(z.active, 0), 'messages', coalesce(z.messages, 0),
        'images', coalesce(c.images, 0), 'searches', coalesce(c.searches, 0), 'micros', coalesce(c.micros, 0)) order by g.day)
      from generate_series((select d from today) - 13, (select d from today), interval '1 day') g(day)
      left join new_day n on n.day = g.day::date left join use_day z on z.day = g.day::date left join cost_day c on c.day = g.day::date),
    'storage', jsonb_build_object(
      'db_bytes', pg_database_size(current_database()),
      'chat_bytes', (select coalesce(sum(bytes), 0) from public.zamil_pi_chats),
      'chats', (select count(*) from public.zamil_pi_chats)
    )
  );
$function$;
