-- The owner's tools: what needs attention, gifts, notes to users, a log of every change, the morning report.

create table if not exists public.zamil_admin_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  action text not null,
  uid text,
  n integer not null default 0,
  detail jsonb not null default '{}'::jsonb,
  -- One press of a button is one change, however often it is sent.
  key text unique
);
create index if not exists zamil_admin_log_at on public.zamil_admin_log (at desc);
create index if not exists zamil_admin_log_uid on public.zamil_admin_log (uid, action, at desc);
alter table public.zamil_admin_log enable row level security;

create table if not exists public.zamil_notes (
  id bigint generated always as identity primary key,
  uid text not null,
  ar text not null default '',
  en text not null default '',
  at timestamptz not null default now(),
  seen_at timestamptz
);
create index if not exists zamil_notes_new on public.zamil_notes (uid, id desc) where seen_at is null;
alter table public.zamil_notes enable row level security;
revoke all on public.zamil_admin_log, public.zamil_notes from anon, authenticated;

-- One meaning for each group of people, wherever it is used (the list, the messages, the to-do cards).
create or replace function public.zamil_admin_match(b public.zamil_pi_users, f text, p_free integer)
returns boolean language sql stable set search_path to '' as $$
  select case f
    when 'pass' then b.plan <> 'free' and b.plan_until > now()
    when 'free' then not (b.plan <> 'free' and b.plan_until > now())
    when 'paid' then exists (select 1 from public.zamil_pi_payments p where p.uid = b.uid and p.status = 'completed')
    when 'active' then b.last_seen_at > now() - interval '7 days'
    when 'silent' then b.free_used = 0 and b.created_at < now() - interval '1 hour' and not (b.plan <> 'free' and b.plan_until > now())
      and not exists (select 1 from public.zamil_usage z where z.subject = 'pi:' || b.uid and z.kind in ('message', 'pack'))
    when 'trial_done' then not (b.plan <> 'free' and b.plan_until > now()) and b.free_used >= p_free and not (b.extra_messages > 0 and b.extra_messages_until > now())
      and not exists (select 1 from public.zamil_pi_payments p where p.uid = b.uid and p.status = 'completed')
    when 'stalled' then exists (select 1 from public.zamil_pi_payments p where p.uid = b.uid and p.status <> 'completed' and p.created_at > now() - interval '14 days'
      and not exists (select 1 from public.zamil_pi_payments d where d.uid = b.uid and d.status = 'completed' and d.created_at > p.created_at))
    when 'saw_plans' then exists (select 1 from public.zamil_events e where e.uid = b.uid and e.event = 'view_plans' and e.day > current_date - 30)
      and not exists (select 1 from public.zamil_pi_payments p where p.uid = b.uid and p.status = 'completed')
    when 'expiring' then b.plan <> 'free' and b.plan_until between now() and now() + interval '3 days'
    when 'lapsed' then b.plan <> 'free' and b.plan_until < now() and b.plan_until > now() - interval '60 days'
    else true end;
$$;

do $do$
declare
  d text := pg_get_functiondef('public.zamil_admin_users(text, jsonb)'::regprocedure);
  o text;
  i integer;
  j integer;
begin
  if position('zamil_admin_match' in d) = 0 then
    i := position('and case v_filter' in d);
    j := position('else true end' in d);
    if i = 0 or j < i then raise exception 'filter not found'; end if;
    d := substr(d, 1, i - 1) || 'and public.zamil_admin_match(b, v_filter, coalesce((a ->> ''free'')::integer, 10))' || substr(d, j + length('else true end'));
    o := d;
    -- Profit: all that was paid, less all the cost that is kept.
    d := replace(d, $a$'paid_pi', coalesce(y.pi, 0))$a$, $b$'paid_pi', coalesce(y.pi, 0), 'paid_usd', coalesce(y.usd, 0), 'all_micros', coalesce(w.m, 0))$b$);
    d := replace(d, $a$left join lateral (select count(*) n, sum(amount_pi) pi from public.zamil_pi_payments where uid = x.uid and status = 'completed') y on true$a$,
      $b$left join lateral (select count(*) n, sum(p.amount_pi) pi, sum(q.usd) usd from public.zamil_pi_payments p left join public.zamil_pi_quotes q on q.id = p.quote_id where p.uid = x.uid and p.status = 'completed') y on true
        left join lateral (select sum(micros) m from public.zamil_spend where subject in (x.uid, 'pack:' || x.uid, 'img:' || x.uid)) w on true$b$);
    if d = o or position(') w on true' in d) = 0 then raise exception 'row not found'; end if;
    execute d;
  end if;
end $do$;

create or replace function public.zamil_admin_tools(p_action text, a jsonb)
returns jsonb language plpgsql set search_path to '' as $fn$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_free integer := coalesce((a ->> 'free')::integer, 10);
  v_skip text[] := array(select jsonb_array_elements_text(coalesce(a -> 'skip', '[]'::jsonb)));
  v_uid text := a ->> 'uid';
  v_n integer := coalesce((a ->> 'n')::integer, 0);
  v_key text := nullif(left(a ->> 'key', 60), '');
  v_used integer;
  u public.zamil_pi_users;
  r jsonb;
begin
  if p_action = 'admin_today' then
    return jsonb_build_object(
      'groups', coalesce((select jsonb_agg(jsonb_build_object('kind', g.kind, 'total', g.total, 'people', g.people) order by g.o) from (
        select f.kind, f.o, count(*) total, (jsonb_agg(jsonb_build_object('uid', b.uid, 'username', b.username, 'at', b.last_seen_at, 'until', b.plan_until) order by b.last_seen_at desc)) people
        from (values ('stalled', 1), ('expiring', 2), ('trial_done', 3), ('silent', 6)) f(kind, o)
        join public.zamil_pi_users b on b.last_seen_at > now() - interval '30 days' and b.uid <> all (v_skip) and public.zamil_admin_match(b, f.kind, v_free)
        where not exists (select 1 from public.zamil_admin_log l where l.uid = b.uid and l.action = 'dismiss' and l.detail ->> 'kind' = f.kind and l.at > now() - interval '7 days')
        group by f.kind, f.o
        union all
        -- A pass that has cost most of its price.
        select 'loss', 4, count(*), jsonb_agg(jsonb_build_object('uid', x.uid, 'username', x.username, 'at', x.last_seen_at, 'share', x.share) order by x.share desc) from (
          select b.uid, b.username, b.last_seen_at, round(sum(s.micros) / ((a -> 'prices' ->> b.plan)::numeric * 10000)) share
          from public.zamil_pi_users b join public.zamil_spend s on s.subject = b.uid and s.day >= greatest((b.plan_started_at at time zone 'Africa/Cairo')::date, v_today - case b.plan when 'weekly' then 6 else 29 end)
          where b.plan <> 'free' and b.plan_until > now() and a -> 'prices' ? b.plan and b.uid <> all (v_skip)
          group by b.uid having sum(s.micros) >= (a -> 'prices' ->> b.plan)::numeric * 700000) x
        union all
        -- Far more than this person's usual day.
        select 'spike', 5, count(*), jsonb_agg(jsonb_build_object('uid', x.uid, 'username', x.username, 'at', x.last_seen_at, 'micros', x.now_m) order by x.now_m desc) from (
          select b.uid, b.username, b.last_seen_at, sum(s.micros) filter (where s.day = v_today) now_m
          from public.zamil_spend s join public.zamil_pi_users b on b.uid = s.subject
          where s.day >= v_today - 7 and b.uid <> all (v_skip) group by b.uid
          having coalesce(sum(s.micros) filter (where s.day = v_today), 0) >= 50000
            and coalesce(sum(s.micros) filter (where s.day = v_today), 0) > 3 * coalesce(sum(s.micros) filter (where s.day < v_today), 0) / 7) x
        union all
        select 'errors', 7, count(*), jsonb_agg(jsonb_build_object('uid', x.uid, 'username', x.username, 'at', x.last_seen_at, 'n', x.n) order by x.n desc) from (
          select b.uid, b.username, b.last_seen_at, sum(e.n) n from public.zamil_events e join public.zamil_pi_users b on b.uid = e.uid
          where e.day >= v_today - 1 and (e.event like 'err\_%' or e.event = 'disliked') and b.uid <> all (v_skip) group by b.uid having sum(e.n) >= 3) x
      ) g where g.total > 0), '[]'::jsonb),
      'report', public.zamil_admin_report(v_today - 1),
      'log', coalesce((select jsonb_agg(jsonb_build_object('at', l.at, 'action', l.action, 'uid', l.uid, 'username', b.username, 'n', l.n, 'detail', l.detail) order by l.id desc)
        from (select * from public.zamil_admin_log where action not in ('dismiss', 'message') order by id desc limit 15) l left join public.zamil_pi_users b on b.uid = l.uid), '[]'::jsonb));

  elsif p_action = 'admin_dismiss' then
    insert into public.zamil_admin_log (action, uid, detail) values ('dismiss', v_uid, jsonb_build_object('kind', left(a ->> 'kind', 20)));
    return jsonb_build_object('ok', true);

  elsif p_action = 'admin_gift' then
    perform pg_advisory_xact_lock(hashtext('zamil_admin_gift'));
    if v_key is not null and exists (select 1 from public.zamil_admin_log where key = v_key) then return jsonb_build_object('ok', true, 'already', true); end if;
    select * into u from public.zamil_pi_users where uid = v_uid for update;
    if not found then return jsonb_build_object('ok', false, 'error', 'no_user'); end if;
    if a ->> 'what' = 'messages' then
      if v_n < 1 or v_n > 50 then return jsonb_build_object('ok', false, 'error', 'bad_amount'); end if;
      select coalesce(sum(n), 0) into v_used from public.zamil_admin_log where action = 'gift_messages' and at > now() - interval '1 day';
      if v_used + v_n > 300 then return jsonb_build_object('ok', false, 'error', 'gift_limit'); end if;
      update public.zamil_pi_users set
        extra_messages = case when extra_messages_until > now() then extra_messages else 0 end + v_n,
        extra_messages_until = greatest(coalesce(extra_messages_until, now()), now() + interval '30 days') where uid = v_uid;
    elsif a ->> 'what' = 'days' then
      if v_n < 1 or v_n > 3 then return jsonb_build_object('ok', false, 'error', 'bad_amount'); end if;
      select coalesce(sum(n), 0) into v_used from public.zamil_admin_log where action = 'gift_days' and at > now() - interval '1 day';
      if v_used + v_n > 15 then return jsonb_build_object('ok', false, 'error', 'gift_limit'); end if;
      -- Someone with a pass gets longer; everyone else gets Plus for these days.
      if public.zamil_pi_tier(u) = 'free' then
        update public.zamil_pi_users set plan = 'plus', plan_started_at = now(), plan_until = now() + make_interval(days => v_n), expiry_notified_for = null where uid = v_uid;
      else
        update public.zamil_pi_users set plan_until = plan_until + make_interval(days => v_n) where uid = v_uid;
      end if;
    else
      return jsonb_build_object('ok', false, 'error', 'bad_gift');
    end if;
    insert into public.zamil_admin_log (action, uid, n, key) values ('gift_' || (a ->> 'what'), v_uid, v_n, v_key);
    insert into public.zamil_notes (uid, ar, en) values (v_uid, left(a ->> 'ar', 400), left(a ->> 'en', 400));
    return jsonb_build_object('ok', true);

  elsif p_action = 'admin_message' then
    perform pg_advisory_xact_lock(hashtext('zamil_admin_message'));
    if v_key is not null and exists (select 1 from public.zamil_admin_log where key = v_key) then return jsonb_build_object('ok', true, 'already', true, 'uids', '[]'::jsonb); end if;
    if length(btrim(coalesce(a ->> 'ar', '') || coalesce(a ->> 'en', ''))) < 3 then return jsonb_build_object('ok', false, 'error', 'empty'); end if;
    with who as (
      select b.uid from public.zamil_pi_users b
      where case when v_uid is not null then b.uid = v_uid
        else public.zamil_admin_match(b, a ->> 'filter', v_free) and b.uid <> all (v_skip)
          -- Nobody hears from a group message twice in three days.
          and not exists (select 1 from public.zamil_admin_log l where l.uid = b.uid and l.action = 'message' and l.at > now() - interval '3 days') end
      order by b.last_seen_at desc limit 500
    ), noted as (
      insert into public.zamil_notes (uid, ar, en) select uid, left(coalesce(a ->> 'ar', ''), 400), left(coalesce(a ->> 'en', ''), 400) from who where not coalesce((a ->> 'preview')::boolean, false) returning uid
    ), logged as (
      insert into public.zamil_admin_log (action, uid, n) select 'message', uid, 1 from noted returning uid
    )
    select jsonb_build_object('ok', true, 'count', (select count(*) from who), 'uids', coalesce((select jsonb_agg(uid) from logged), '[]'::jsonb)) into r;
    if not coalesce((a ->> 'preview')::boolean, false) then
      insert into public.zamil_admin_log (action, uid, n, detail, key)
        values ('message_sent', v_uid, (r ->> 'count')::integer, jsonb_build_object('to', coalesce(a ->> 'filter', 'one'), 'ar', left(a ->> 'ar', 400), 'en', left(a ->> 'en', 400)), v_key);
    end if;
    return r;

  elsif p_action = 'admin_log' then
    insert into public.zamil_admin_log (action, detail) values (left(a ->> 'what', 30), coalesce(a -> 'detail', '{}'::jsonb));
    return jsonb_build_object('ok', true);

  elsif p_action = 'admin_report' then
    delete from public.zamil_notes where at < now() - interval '60 days';
    delete from public.zamil_admin_log where at < now() - interval '365 days';
    return public.zamil_admin_report(v_today - 1);

  elsif p_action = 'admin_calc' then
    -- What one message really costs, and how much of their limits pass holders use.
    return (select jsonb_build_object(
      'messages', coalesce((select sum(used) from public.zamil_usage where day >= v_today - 29 and kind in ('message', 'trial', 'pack') and subject like 'pi:%'), 0),
      'message_micros', coalesce(sum(s.micros) filter (where split_part(s.kind, ':', 1) not in ('image', 'search', 'research', 'eval', 'test', 'expert')), 0),
      'searches', coalesce(sum(s.calls) filter (where s.kind like 'search:%'), 0), 'search_micros', coalesce(sum(s.micros) filter (where s.kind like 'search:%'), 0),
      'active_days', coalesce((select count(*) from (select distinct subject, day from public.zamil_usage where day >= v_today - 29 and kind = 'message') z), 0),
      'pass_messages', coalesce((select sum(used) from public.zamil_usage where day >= v_today - 29 and kind = 'message' and subject like 'pi:%'), 0))
      from public.zamil_spend s where s.day >= v_today - 29 and s.subject <> 'system');

  elsif p_action = 'admin_digest' then
    return jsonb_build_object('today', v_today,
      'people', coalesce((select jsonb_agg(to_jsonb(t)) from (
        select b.uid, b.username, public.zamil_pi_tier(b) plan, b.created_at::date joined, b.last_seen_at::date last_seen, coalesce(z.m7, 0) messages_7d, coalesce(z.m30, 0) messages_30d,
          coalesce(s.i7, 0) images_7d, coalesce(s.i30, 0) images_30d, round(coalesce(s.c7, 0) / 1e6, 4) cost_usd_7d, round(coalesce(s.c30, 0) / 1e6, 4) cost_usd_30d, coalesce(y.usd, 0) paid_usd_all, coalesce(y.pi, 0) paid_pi_all, y.last_buy last_purchase
        from public.zamil_pi_users b
        left join lateral (select sum(used) filter (where day > v_today - 7) m7, sum(used) m30 from public.zamil_usage where subject = 'pi:' || b.uid and day > v_today - 30 and kind in ('message', 'trial', 'pack')) z on true
        left join lateral (select sum(micros) filter (where day > v_today - 7) c7, sum(micros) c30, sum(calls) filter (where kind = 'image' and day > v_today - 7) i7, sum(calls) filter (where kind = 'image') i30
          from public.zamil_spend where subject in (b.uid, 'pack:' || b.uid, 'img:' || b.uid) and day > v_today - 30) s on true
        left join lateral (select sum(q.usd) usd, sum(p.amount_pi) pi, max(p.completed_at)::date as last_buy from public.zamil_pi_payments p left join public.zamil_pi_quotes q on q.id = p.quote_id where p.uid = b.uid and p.status = 'completed') y on true
        order by b.last_seen_at desc limit 150) t), '[]'::jsonb),
      'sales_30d', coalesce((select jsonb_agg(to_jsonb(t)) from (select p.item, p.status, count(*) n, sum(p.amount_pi) pi, sum(q.usd) usd from public.zamil_pi_payments p left join public.zamil_pi_quotes q on q.id = p.quote_id
        where p.created_at > now() - interval '30 days' group by 1, 2) t), '[]'::jsonb),
      'features_30d', coalesce((select jsonb_agg(to_jsonb(t)) from (select e.event, sum(e.n) times, count(distinct e.uid) people from public.zamil_events e where e.day > v_today - 30 group by 1 order by 2 desc limit 40) t), '[]'::jsonb),
      'cost_by_kind_30d', coalesce((select jsonb_agg(to_jsonb(t)) from (select split_part(s.kind, ':', 1) kind, round(sum(s.micros) / 1e6, 4) usd, sum(s.calls) calls from public.zamil_spend s where s.day > v_today - 30 group by 1 order by 2 desc) t), '[]'::jsonb));
  end if;
  raise exception 'unknown action %', p_action;
end $fn$;

create or replace function public.zamil_admin_report(p_day date)
returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object('day', p_day,
    'new_users', (select count(*) from public.zamil_pi_users where (created_at at time zone 'Africa/Cairo')::date = p_day),
    'active', (select count(distinct subject) from public.zamil_usage where day = p_day and subject like 'pi:%' and kind in ('message', 'trial', 'pack')),
    'messages', (select coalesce(sum(used), 0) from public.zamil_usage where day = p_day and subject like 'pi:%' and kind in ('message', 'trial', 'pack')),
    'images', (select coalesce(sum(calls), 0) from public.zamil_spend where day = p_day and kind = 'image'),
    'micros', (select coalesce(sum(micros), 0) from public.zamil_spend where day = p_day),
    'micros_usual', (select coalesce(sum(micros), 0) / 7 from public.zamil_spend where day between p_day - 7 and p_day - 1),
    'sales', (select count(*) from public.zamil_pi_payments where status = 'completed' and (completed_at at time zone 'Africa/Cairo')::date = p_day),
    'pi', (select coalesce(sum(amount_pi), 0) from public.zamil_pi_payments where status = 'completed' and (completed_at at time zone 'Africa/Cairo')::date = p_day),
    'unfinished', (select count(*) from public.zamil_pi_payments where status <> 'completed' and (created_at at time zone 'Africa/Cairo')::date = p_day),
    'errors', (select coalesce(sum(n), 0) from public.zamil_events where day = p_day and event like 'err\_%'),
    'alerts', (select count(*) from public.zamil_security_alerts where (at at time zone 'Africa/Cairo')::date = p_day));
$$;
revoke all on function public.zamil_admin_match(public.zamil_pi_users, text, integer), public.zamil_admin_tools(text, jsonb), public.zamil_admin_report(date) from public, anon, authenticated;

do $do$
declare d text := pg_get_functiondef('public.zamil_agent_call(text, text, jsonb)'::regprocedure); o text := d;
begin
  if position('zamil_admin_tools' in d) > 0 then return; end if;
  d := replace(d, $a$    return public.zamil_admin_users(p_action, a);
$a$, $b$    return public.zamil_admin_users(p_action, a);

  elsif left(p_action, 6) = 'admin_' then
    return public.zamil_admin_tools(p_action, a);

  elsif p_action = 'note_seen' then
    update public.zamil_notes set seen_at = now() where id = (a ->> 'note')::bigint and uid = v_uid and seen_at is null;
    return jsonb_build_object('ok', found);
$b$);
  if d = o then raise exception 'admin_users call not found'; end if;
  execute d;
end $do$;

do $do$
declare d text := pg_get_functiondef('public.zamil_pi_call(text, text, jsonb)'::regprocedure); o text;
begin
  if position('zamil_notes' in d) = 0 then
    o := d;
    d := replace(d, $a$    return jsonb_build_object('user', public.zamil_pi_user_json(u), 'used',$a$, $b$    return jsonb_build_object('user', public.zamil_pi_user_json(u),
      'note', (select jsonb_build_object('id', x.id, 'ar', x.ar, 'en', x.en) from public.zamil_notes x where x.uid = v_uid and x.seen_at is null and x.at > now() - interval '30 days' order by x.id desc limit 1), 'used',$b$);
    if d = o then raise exception 'quota_status not found'; end if;
    o := d;
    -- Given messages have a budget too, like bought ones.
    d := replace(d, $a$        'pack_usd', (select coalesce(sum(zq.usd), 0)$a$, $b$        'pack_usd', (select coalesce(sum(l.n), 0) * 0.01 from public.zamil_admin_log l where l.uid = v_uid and l.action = 'gift_messages' and l.at > now() - interval '31 days') + (select coalesce(sum(zq.usd), 0)$b$);
    if d = o then raise exception 'spend_status not found'; end if;
    execute d;
  end if;
end $do$;

do $do$
declare d text := pg_get_functiondef('public.zamil_account_wipe(text)'::regprocedure); o text := d;
begin
  if position('zamil_notes' in d) > 0 then return; end if;
  d := replace(d, '  delete from public.zamil_events where uid = p_uid;', '  delete from public.zamil_events where uid = p_uid;
  delete from public.zamil_notes where uid = p_uid;
  update public.zamil_admin_log set uid = null where uid = p_uid;');
  if d = o then raise exception 'account_wipe not found'; end if;
  execute d;
end $do$;
