-- Admin dashboard numbers (owner only: the server checks the Pi username).
-- Read through zamil_pi_call('admin_stats').

create index if not exists agent_runs_created_idx on public.agent_runs (created_at);

create or replace function public.zamil_pi_admin_stats()
returns jsonb language sql stable security definer set search_path = '' as $$
  with today as (select (now() at time zone 'Africa/Cairo')::date d),
  days as (select generate_series((select d from today) - 13, (select d from today), interval '1 day')::date as day),
  usage_pi as (select * from public.zamil_usage where subject like 'pi:%' and day >= (select d from today) - 13),
  runs as (
    select (created_at at time zone 'Africa/Cairo')::date as day, model, prompt_tokens, cached_tokens, completion_tokens,
           images, coalesce(cardinality(array_positions(tools, 'web_search')), 0) searches,
           coalesce(cardinality(array_positions(tools, 'generate_video')), 0) videos
    from public.agent_runs where created_at >= now() - interval '15 days'
  )
  select jsonb_build_object(
    'generated_at', now(),
    'users', jsonb_build_object(
      'total', (select count(*) from public.zamil_pi_users),
      'new_today', (select count(*) from public.zamil_pi_users where (created_at at time zone 'Africa/Cairo')::date = (select d from today)),
      'new_7d', (select count(*) from public.zamil_pi_users where created_at >= now() - interval '7 days'),
      'active_today', (select count(distinct subject) from usage_pi where day = (select d from today)),
      'active_7d', (select count(distinct subject) from usage_pi where day >= (select d from today) - 6),
      'with_notifications', (select count(*) from public.zamil_pi_users where notify)
    ),
    'tiers', (select coalesce(jsonb_object_agg(tier, n), '{}'::jsonb) from (
      select public.zamil_pi_tier(u) tier, count(*) n from public.zamil_pi_users u group by 1) t),
    'usage_today', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (
      select kind, sum(used) n from usage_pi where day = (select d from today) group by kind) t),
    'payments', jsonb_build_object(
      'completed_30d', (select count(*) from public.zamil_pi_payments where status = 'completed' and completed_at >= now() - interval '30 days'),
      'pi_30d', (select coalesce(sum(amount_pi), 0) from public.zamil_pi_payments where status = 'completed' and completed_at >= now() - interval '30 days'),
      'completed_all', (select count(*) from public.zamil_pi_payments where status = 'completed'),
      'pi_all', (select coalesce(sum(amount_pi), 0) from public.zamil_pi_payments where status = 'completed'),
      'by_item_30d', (select coalesce(jsonb_object_agg(item, jsonb_build_object('n', n, 'pi', pi)), '{}'::jsonb) from (
        select item, count(*) n, sum(amount_pi) pi from public.zamil_pi_payments
        where status = 'completed' and completed_at >= now() - interval '30 days' group by item) t),
      'recent', (select coalesce(jsonb_agg(r order by r.ts desc), '[]'::jsonb) from (
        select coalesce(u.username, '?') username, p.item, p.amount_pi, p.status, p.network, coalesce(p.completed_at, p.created_at) as ts
        from public.zamil_pi_payments p left join public.zamil_pi_users u on u.uid = p.uid
        order by coalesce(p.completed_at, p.created_at) desc limit 12) r)
    ),
    'daily', (select jsonb_agg(jsonb_build_object(
        'day', d.day,
        'new_users', (select count(*) from public.zamil_pi_users where (created_at at time zone 'Africa/Cairo')::date = d.day),
        'active', (select count(distinct subject) from usage_pi where day = d.day),
        'messages', (select coalesce(sum(used), 0) from usage_pi where day = d.day and kind = 'message'),
        'models', (select coalesce(jsonb_object_agg(model, jsonb_build_object('runs', n, 'prompt', p, 'cached', c, 'completion', o)), '{}'::jsonb) from (
            select model, count(*) n, sum(prompt_tokens) p, sum(cached_tokens) c, sum(completion_tokens) o from runs where runs.day = d.day group by model) m),
        'images', (select coalesce(sum(images), 0) from runs where runs.day = d.day),
        'searches', (select coalesce(sum(searches), 0) from runs where runs.day = d.day),
        'videos', (select coalesce(sum(videos), 0) from runs where runs.day = d.day)
      ) order by d.day) from days d),
    'storage', jsonb_build_object(
      'db_bytes', pg_database_size(current_database()),
      'chat_bytes', (select coalesce(sum(bytes), 0) from public.zamil_pi_chats),
      'chats', (select count(*) from public.zamil_pi_chats)
    )
  );
$$;
revoke all on function public.zamil_pi_admin_stats() from public, anon, authenticated;

-- Route the new action through zamil_pi_call (patched in place so the rest of it stays as is),
-- and keep agent_runs to 90 days in the daily cleanup.
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.zamil_pi_call(text,text,jsonb)'::regprocedure);
  if position('admin_stats' in d) = 0 then
    d := replace(d, $r$  raise exception 'unknown action %', p_action;$r$,
      $r$  if p_action = 'admin_stats' then return public.zamil_pi_admin_stats(); end if;
  raise exception 'unknown action %', p_action;$r$);
    d := replace(d, $r$    delete from public.zamil_pi_rate where window_start < now() - interval '1 hour';$r$,
      $r$    delete from public.agent_runs where created_at < now() - interval '90 days';
    delete from public.zamil_pi_rate where window_start < now() - interval '1 hour';$r$);
    execute d;
  end if;
end $do$;
revoke all on function public.zamil_pi_call(text, text, jsonb) from public;
grant execute on function public.zamil_pi_call(text, text, jsonb) to anon, authenticated;
