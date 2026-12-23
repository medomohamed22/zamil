-- Usage counts for the owner's dashboard: which feature, which day, how many times.
-- Never any content. Kept 90 days.
create table if not exists public.zamil_events (
  uid text not null,
  day date not null,
  event text not null,
  n integer not null default 1,
  primary key (uid, day, event)
);
create index if not exists zamil_events_day on public.zamil_events (day);
alter table public.zamil_events enable row level security;
revoke all on public.zamil_events from anon, authenticated;

-- What the daily limits already counted, so the table doesn't start empty.
insert into public.zamil_events (uid, day, event, n)
select substr(s.subject, 4), s.day, case s.kind when 'message' then 'chat' when 'app' then 'apps' when 'smart' then 'expert' else s.kind end, s.used
from public.zamil_usage s where s.subject like 'pi:%' and s.used > 0 and s.kind in ('message', 'image', 'code', 'smart', 'app', 'search', 'deep')
on conflict do nothing;

create or replace function public.zamil_track(p_uid text, p_events jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.zamil_events as t (uid, day, event, n)
  select p_uid, (now() at time zone 'Africa/Cairo')::date, e.x, count(*)
  from jsonb_array_elements_text(p_events) e(x)
  where p_uid is not null and e.x ~ '^[a-z_]{2,40}$'
  group by e.x
  on conflict (uid, day, event) do update set n = t.n + excluded.n;
$$;

-- p_days: 7 or 30. p_skip: usernames left out (the owner). p_free: size of the free trial.
create or replace function public.zamil_insights(p_days integer, p_skip text[], p_free integer)
returns jsonb language sql stable security definer set search_path = '' as $$
  with td as (select (now() at time zone 'Africa/Cairo')::date d),
  people as (select u.*, (u.created_at at time zone 'Africa/Cairo')::date born from public.zamil_pi_users u where not (lower(coalesce(u.username, '')) = any (p_skip))),
  ev as (select e.*, e.day > td.d - p_days as cur from public.zamil_events e join people p on p.uid = e.uid cross join td where e.day > td.d - 2 * p_days),
  payers as (select x.uid, min(x.completed_at) first_at, count(*) passes from public.zamil_pi_payments x join people p on p.uid = x.uid
    where x.status = 'completed' and x.item <> 'images' group by x.uid),
  fresh as (select p.uid, p.born, p.last_seen_at,
      p.free_used > 0 or exists (select 1 from public.zamil_events e where e.uid = p.uid and e.event = 'chat') as chatted,
      p.free_used >= p_free as trial_done,
      exists (select 1 from payers y where y.uid = p.uid) as paid,
      exists (select 1 from public.zamil_pi_payments y where y.uid = p.uid) or exists (select 1 from public.zamil_events e where e.uid = p.uid and e.event = 'pay_start') as checkout,
      exists (select 1 from public.zamil_events e where e.uid = p.uid and e.event = 'view_plans') as plans
    from people p cross join td where p.born > td.d - p_days)
  select jsonb_build_object(
    'days', p_days,
    'since', (select min(e.day) from public.zamil_events e where e.event like 'open\_%'),
    'active', (select count(distinct uid) from ev where cur),
    'active_prev', (select count(distinct uid) from ev where not cur),
    'funnel', (select jsonb_build_object('signup', count(*), 'chat', count(*) filter (where chatted), 'trial_done', count(*) filter (where trial_done),
        'plans', count(*) filter (where plans or checkout or paid), 'checkout', count(*) filter (where checkout or paid), 'paid', count(*) filter (where paid)) from fresh),
    'returned', (select jsonb_build_object('of', count(*), 'n', count(*) filter (where (f.last_seen_at at time zone 'Africa/Cairo')::date > f.born
        or exists (select 1 from public.zamil_events e where e.uid = f.uid and e.day > f.born))) from fresh f cross join td where f.born < td.d),
    'conversion', jsonb_build_object(
      'users', (select count(*) from people),
      'payers', (select count(*) from payers),
      'renewed', (select count(*) from payers where passes > 1),
      'active_now', (select count(*) from people p where p.plan <> 'free' and p.plan_until > now()),
      'lapsed', (select count(*) from people p join payers y on y.uid = p.uid where p.plan_until is null or p.plan_until <= now()),
      'days_to_pay', (select round((percentile_cont(0.5) within group (order by greatest(0, extract(epoch from y.first_at - p.created_at) / 86400)))::numeric, 1) from payers y join people p on p.uid = y.uid)),
    'events', coalesce((select jsonb_agg(jsonb_build_object('event', z.event, 'users', z.users, 'n', z.n, 'prev', z.prev, 'paid_after', z.paid_after) order by z.users desc, z.n desc) from (
      select e.event, count(distinct e.uid) filter (where e.cur) users, coalesce(sum(e.n) filter (where e.cur), 0) n, count(distinct e.uid) filter (where not e.cur) prev,
        count(distinct e.uid) filter (where e.cur and e.event like 'stop\_%' and exists (select 1 from public.zamil_pi_payments y where y.uid = e.uid and y.status = 'completed'
          and (y.completed_at at time zone 'Africa/Cairo')::date between e.day and e.day + 7)) paid_after
      from ev e group by e.event) z where z.users > 0), '[]'::jsonb));
$$;
revoke all on function public.zamil_track(text, jsonb) from public, anon, authenticated;
revoke all on function public.zamil_insights(integer, text[], integer) from public, anon, authenticated;

do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.zamil_agent_call(text,text,jsonb)'::regprocedure);
  if position('''insights''' in d) > 0 then return; end if;
  n := replace(d, $r$  elsif p_action = 'cleanup' then$r$, $r$  elsif p_action = 'track' then
    perform public.zamil_track(v_uid, a -> 'events');
    return jsonb_build_object('ok', true);

  elsif p_action = 'insights' then
    return public.zamil_insights(least(greatest((a ->> 'days')::integer, 1), 45), array(select jsonb_array_elements_text(coalesce(a -> 'skip', '[]'::jsonb))), (a ->> 'free')::integer);

  elsif p_action = 'cleanup' then
    delete from public.zamil_events where day < current_date - 90;$r$);
  if n = d then raise exception 'insights: cleanup not found'; end if;
  execute n;
end $do$;
revoke all on function public.zamil_agent_call(text, text, jsonb) from public;
grant execute on function public.zamil_agent_call(text, text, jsonb) to anon, authenticated;
