-- Rate limits shared by every server, and a short record of refused attempts with alerts for the owner.
create table if not exists public.zamil_security (
  hour timestamptz not null,
  kind text not null,
  place text not null,
  who text not null,
  n integer not null default 0,
  last_at timestamptz not null default now(),
  primary key (hour, kind, place, who)
);
create table if not exists public.zamil_security_alerts (
  id bigint generated always as identity primary key,
  kind text not null,
  n integer not null,
  people integer not null,
  at timestamptz not null default now()
);
alter table public.zamil_security enable row level security;
alter table public.zamil_security_alerts enable row level security;
revoke all on public.zamil_security, public.zamil_security_alerts from anon, authenticated;

create or replace function public.zamil_guard(p_action text, a jsonb) returns jsonb
language plpgsql set search_path to '' as $f$
declare
  v_n integer;
  v_start timestamptz;
  v_window interval;
  v_cost integer;
  v_hour timestamptz := date_trunc('hour', now());
  v_full boolean;
  v_alerts jsonb;
begin
  if p_action = 'guard_hit' then
    v_window := make_interval(secs => least(greatest((a ->> 'window_s')::integer, 1), 3600));
    v_cost := least(greatest(coalesce((a ->> 'cost')::integer, 1), 1), 1000);
    insert into public.zamil_pi_rate as t (key, window_start, count) values ('g:' || left(a ->> 'key', 120), now(), v_cost)
      on conflict (key) do update set
        count = case when t.window_start < now() - v_window then v_cost else least(t.count + v_cost, 1000000) end,
        window_start = case when t.window_start < now() - v_window then now() else t.window_start end
      returning count, window_start into v_n, v_start;
    return jsonb_build_object('ok', v_n <= (a ->> 'limit')::integer, 'left', greatest(0, (a ->> 'limit')::integer - v_n),
      'retry_after', greatest(1, ceil(extract(epoch from (v_start + v_window - now())))::integer));

  elsif p_action = 'guard_log' then
    -- A flood of made-up addresses can't fill the table: past 2,000 rows an hour they are counted together.
    select count(*) >= 2000 into v_full from public.zamil_security where hour = v_hour;
    insert into public.zamil_security as s (hour, kind, place, who, n)
      select v_hour, left(x ->> 'kind', 30), case when v_full then '*' else left(x ->> 'place', 80) end, case when v_full then '*' else left(x ->> 'who', 24) end,
        sum(least(greatest((x ->> 'n')::integer, 1), 100000))
      from (select e.value as x from jsonb_array_elements(coalesce(a -> 'items', '[]'::jsonb)) e limit 40) y group by 1, 2, 3, 4
      on conflict (hour, kind, place, who) do update set n = least(s.n + excluded.n, 1000000000), last_at = now();
    perform pg_advisory_xact_lock(hashtext('zamil_guard_alerts'));
    with busy as (
      select s.kind, sum(s.n)::integer n, count(distinct s.who)::integer people from public.zamil_security s
      where s.last_at > now() - interval '1 hour' and a -> 'limits' ? s.kind group by s.kind
    ), new as (
      insert into public.zamil_security_alerts (kind, n, people)
      select b.kind, b.n, b.people from busy b where b.n >= (a -> 'limits' ->> b.kind)::integer
        and not exists (select 1 from public.zamil_security_alerts p where p.kind = b.kind and p.at > now() - interval '6 hours')
      returning kind, n, people
    )
    select coalesce(jsonb_agg(to_jsonb(new)), '[]'::jsonb) into v_alerts from new;
    return jsonb_build_object('alerts', v_alerts);

  elsif p_action = 'guard_report' then
    return jsonb_build_object(
      'kinds', coalesce((select jsonb_agg(to_jsonb(t) order by t.last desc) from (
        select s.kind, sum(s.n) n, count(distinct s.who) people, max(s.last_at) last,
          (select x.place from public.zamil_security x where x.kind = s.kind and x.hour > now() - interval '7 days' group by x.place order by sum(x.n) desc limit 1) place
        from public.zamil_security s where s.hour > now() - interval '7 days' and s.kind <> 'csp' group by s.kind) t), '[]'::jsonb),
      'csp', coalesce((select jsonb_agg(to_jsonb(t) order by t.n desc) from (
        select s.place, sum(s.n) n from public.zamil_security s where s.hour > now() - interval '7 days' and s.kind = 'csp' group by s.place order by sum(s.n) desc limit 20) t), '[]'::jsonb),
      'alerts', coalesce((select jsonb_agg(to_jsonb(t) order by t.at desc) from (
        select kind, n, people, at from public.zamil_security_alerts where at > now() - interval '7 days' order by at desc limit 10) t), '[]'::jsonb));

  elsif p_action = 'guard_cleanup' then
    delete from public.zamil_security where hour < now() - interval '30 days';
    delete from public.zamil_security_alerts where at < now() - interval '30 days';
    return jsonb_build_object('ok', true);
  end if;
  raise exception 'unknown action %', p_action;
end $f$;
revoke all on function public.zamil_guard(text, jsonb) from public, anon, authenticated;

do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.zamil_agent_call(text,text,jsonb)'::regprocedure);
  if position('zamil_guard' in d) > 0 then return; end if;
  n := replace(d, $r$  elsif p_action = 'cleanup' then
$r$, $r$  elsif left(p_action, 6) = 'guard_' then
    return public.zamil_guard(p_action, a);

  elsif p_action = 'cleanup' then
    perform public.zamil_guard('guard_cleanup', '{}'::jsonb);
$r$);
  if n = d then raise exception 'guard: cleanup not found'; end if;
  execute n;
end $do$;
revoke all on function public.zamil_agent_call(text, text, jsonb) from public;
grant execute on function public.zamil_agent_call(text, text, jsonb) to anon, authenticated;

-- Reported by the security advisor.
alter function public.zamil_pi_tier(public.zamil_pi_users) set search_path to '';
alter function public.zamil_pi_user_json(public.zamil_pi_users) set search_path to '';
