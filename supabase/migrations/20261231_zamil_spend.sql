-- Real money per user: what each reply, image and search cost us (micro-dollars),
-- so a pass can never cost more than it earns. Plus daily quotas for searches and Opus.
alter table public.zamil_usage drop constraint if exists zamil_usage_kind_check;
alter table public.zamil_usage add constraint zamil_usage_kind_check
  check (kind in ('message', 'image', 'video', 'code', 'smart', 'app', 'stash', 'search', 'deep'));

create table if not exists public.zamil_spend (
  subject text not null,
  day date not null,
  kind text not null,
  micros bigint not null default 0,
  calls integer not null default 0,
  primary key (subject, day, kind)
);
create index if not exists zamil_spend_day on public.zamil_spend (day);
alter table public.zamil_spend enable row level security;
revoke all on public.zamil_spend from anon, authenticated;

-- When the current pass began (a new or different pass starts a fresh budget).
alter table public.zamil_pi_users add column if not exists plan_started_at timestamptz;

do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.zamil_pi_call(text,text,jsonb)'::regprocedure);
  if position('''spend_add''' in d) > 0 then return; end if;

  n := replace(d, $r$          plan = p.item,
          plan_until = now() + make_interval(days => v_days),$r$, $r$          plan = p.item,
          plan_started_at = now(),
          plan_until = now() + make_interval(days => v_days),$r$);
  if n = d then raise exception 'spend: payment_complete not found'; end if;
  d := n;

  n := replace(d, $r$  elsif p_action = 'kv_put' then$r$, $r$  elsif p_action = 'spend_add' then
    insert into public.zamil_spend as s (subject, day, kind, micros, calls)
    select coalesce(v_uid, 'system'), (now() at time zone 'Africa/Cairo')::date, left(e.x ->> 'kind', 60),
           sum(least(greatest((e.x ->> 'micros')::bigint, 0), 50000000)), sum(coalesce((e.x ->> 'calls')::integer, 1))
    from jsonb_array_elements(coalesce(a -> 'items', '[]'::jsonb)) e(x)
    where e.x ->> 'kind' is not null
    group by left(e.x ->> 'kind', 60)
    on conflict (subject, day, kind) do update set micros = s.micros + excluded.micros, calls = s.calls + excluded.calls;
    return jsonb_build_object('ok', true);

  elsif p_action = 'spend_status' then
    -- This user's spend in the last 7 / 30 days (never before the current pass began), and everyone's today.
    select * into u from public.zamil_pi_users where uid = v_uid;
    return (select jsonb_build_object(
        'd7', coalesce(sum(s.micros) filter (where s.subject = v_uid and s.day > td.d - 7), 0),
        'd30', coalesce(sum(s.micros) filter (where s.subject = v_uid and s.day > td.d - 30), 0),
        'today_all', (select coalesce(sum(x.micros), 0) from public.zamil_spend x where x.day = td.d))
      from (select (now() at time zone 'Africa/Cairo')::date as d) td
      left join public.zamil_spend s on s.subject = v_uid and s.day > td.d - 30
        and s.day >= coalesce((u.plan_started_at at time zone 'Africa/Cairo')::date, '2000-01-01'::date)
      group by td.d);

  elsif p_action = 'spend_report' then
    return coalesce((select jsonb_agg(jsonb_build_object('day', t.day, 'kind', t.kind, 'micros', t.m, 'calls', t.c, 'users', t.us) order by t.day desc, t.m desc)
      from (select s.day, s.kind, sum(s.micros) m, sum(s.calls) c, count(distinct s.subject) us from public.zamil_spend s
            where s.day > (now() at time zone 'Africa/Cairo')::date - least(coalesce((a ->> 'days')::integer, 14), 60)
            group by s.day, s.kind) t), '[]'::jsonb);

  elsif p_action = 'kv_put' then$r$);
  if n = d then raise exception 'spend: kv_put not found'; end if;
  d := n;

  n := replace(d, $r$    delete from public.zamil_pi_kv where key like 'stop:%' and updated_at < now() - interval '1 day';$r$,
    $r$    delete from public.zamil_pi_kv where key like 'stop:%' and updated_at < now() - interval '1 day';
    delete from public.zamil_spend where day < current_date - 120;$r$);
  if n = d then raise exception 'spend: cleanup not found'; end if;
  execute n;
end $do$;
revoke all on function public.zamil_pi_call(text, text, jsonb) from public;
grant execute on function public.zamil_pi_call(text, text, jsonb) to anon, authenticated;
