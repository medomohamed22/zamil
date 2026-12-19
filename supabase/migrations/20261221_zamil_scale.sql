-- Scale on free tiers: one gate call per chat message (burst + quotas),
-- patch-based chat sync, per-plan chat caps, shared key/value cache,
-- daily cleanup, and indexes for the hot queries.

create table if not exists public.zamil_pi_kv (
  key text primary key,
  value jsonb,
  updated_at timestamptz not null default now()
);
create table if not exists public.zamil_pi_rate (
  key text primary key,
  window_start timestamptz not null default now(),
  count integer not null default 0
);
alter table public.zamil_pi_kv enable row level security;
alter table public.zamil_pi_rate enable row level security;
revoke all on table public.zamil_pi_kv, public.zamil_pi_rate from anon, authenticated;

create index if not exists zamil_pi_chats_uid_updated_idx on public.zamil_pi_chats (uid, updated_at desc);
create index if not exists zamil_usage_day_idx on public.zamil_usage (day);
create index if not exists zamil_pi_quotes_expires_idx on public.zamil_pi_quotes (expires_at) where payment_id is null;

-- Keep only the newest N synced chats per user (N by plan; older ones stay on the device).
create or replace function public.zamil_pi_trim_chats(p_uid text, p_caps jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_cap integer;
begin
  if p_caps is null then return; end if;
  select coalesce((p_caps ->> public.zamil_pi_tier(u))::integer, 300) into v_cap from public.zamil_pi_users u where uid = p_uid;
  if v_cap is null then return; end if;
  delete from public.zamil_pi_chats where uid = p_uid and chat_id in (
    select chat_id from public.zamil_pi_chats where uid = p_uid order by updated_at desc offset v_cap);
end $$;
revoke all on function public.zamil_pi_trim_chats(text, jsonb) from public, anon, authenticated;

create or replace function public.zamil_pi_call(p_secret text, p_action text, p_args jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  a jsonb := coalesce(p_args, '{}'::jsonb);
  v_uid text := a ->> 'uid';
  u public.zamil_pi_users;
  q public.zamil_pi_quotes;
  p public.zamil_pi_payments;
  v_tier text;
  v_limit integer;
  r jsonb;
  v_rank_new integer;
  v_rank_cur integer;
  v_days integer;
  v_cap integer;
  c jsonb;
  v_old jsonb;
  v_msgs jsonb;
  v_missing integer;
  v_need jsonb := '[]'::jsonb;
  v_count integer;
  v_start timestamptz;
begin
  if p_secret is null or not exists (
    select 1 from vault.decrypted_secrets where name = 'zamil_media_secret' and decrypted_secret = p_secret
  ) then
    raise exception 'unauthorized';
  end if;

  if p_action = 'user_upsert' then
    insert into public.zamil_pi_users (uid, username, network, notify)
    values (v_uid, a ->> 'username', a ->> 'network', coalesce((a ->> 'notify')::boolean, false))
    on conflict (uid) do update set
      username = coalesce(excluded.username, public.zamil_pi_users.username),
      network = coalesce(excluded.network, public.zamil_pi_users.network),
      notify = public.zamil_pi_users.notify or excluded.notify,
      last_seen_at = now()
    returning * into u;
    return public.zamil_pi_user_json(u);

  elsif p_action = 'user_get' then
    select * into u from public.zamil_pi_users where uid = v_uid;
    if not found then return null; end if;
    return public.zamil_pi_user_json(u);

  elsif p_action = 'quota_use' then
    select * into u from public.zamil_pi_users where uid = v_uid;
    if not found then return jsonb_build_object('ok', false, 'error', 'no_user'); end if;
    v_tier := public.zamil_pi_tier(u);
    v_limit := coalesce((a -> 'limits' -> v_tier ->> (a ->> 'kind'))::integer, 0);
    r := public.zamil_quota_use('pi:' || v_uid, a ->> 'kind', coalesce((a ->> 'amount')::integer, 1), v_limit);
    -- Extra image pack: used once the daily image allowance is spent.
    if (r ->> 'ok')::boolean = false and a ->> 'kind' = 'image' and u.extra_images_until > now()
       and u.extra_images >= coalesce((a ->> 'amount')::integer, 1) then
      update public.zamil_pi_users set extra_images = extra_images - coalesce((a ->> 'amount')::integer, 1) where uid = v_uid;
      r := r || jsonb_build_object('ok', true, 'from_pack', true);
    end if;
    return r || jsonb_build_object('tier', v_tier);

  elsif p_action = 'quota_status' then
    select * into u from public.zamil_pi_users where uid = v_uid;
    if not found then return null; end if;
    return jsonb_build_object('user', public.zamil_pi_user_json(u), 'used', public.zamil_quota_status('pi:' || v_uid));

  elsif p_action = 'video_use' then
    update public.zamil_pi_users set video_credits = video_credits - 1
      where uid = v_uid and plan = 'pro' and plan_until > now() and video_credits > 0
      returning * into u;
    return jsonb_build_object('ok', found);

  elsif p_action = 'quote_create' then
    select * into u from public.zamil_pi_users where uid = v_uid;
    if not found then return jsonb_build_object('error', 'no_user'); end if;
    -- No buying a lower pass while a higher one is active.
    v_tier := public.zamil_pi_tier(u);
    v_rank_new := case a ->> 'item' when 'weekly' then 1 when 'plus' then 2 when 'pro' then 3 else 0 end;
    v_rank_cur := case v_tier when 'weekly' then 1 when 'plus' then 2 when 'pro' then 3 else 0 end;
    if v_rank_new > 0 and v_rank_new < v_rank_cur then
      return jsonb_build_object('error', 'lower_than_current');
    end if;
    insert into public.zamil_pi_quotes (id, uid, item, usd, pi_price_usd, amount_pi, expires_at)
    values (a ->> 'id', v_uid, a ->> 'item', (a ->> 'usd')::numeric, (a ->> 'price')::numeric, (a ->> 'amount')::numeric,
            now() + make_interval(secs => coalesce((a ->> 'ttl')::integer, 600)))
    returning * into q;
    return to_jsonb(q);

  elsif p_action = 'payment_approve' then
    -- The quote must belong to the payer, be unexpired, unused, and match the amount.
    select * into q from public.zamil_pi_quotes where id = a ->> 'quote_id' for update;
    if not found or q.uid <> v_uid then return jsonb_build_object('ok', false, 'error', 'bad_quote'); end if;
    if q.payment_id is not null and q.payment_id <> a ->> 'payment_id' then return jsonb_build_object('ok', false, 'error', 'quote_used'); end if;
    if q.expires_at < now() then return jsonb_build_object('ok', false, 'error', 'quote_expired'); end if;
    if abs(q.amount_pi - (a ->> 'amount')::numeric) > 0.0000001 then return jsonb_build_object('ok', false, 'error', 'amount_mismatch'); end if;
    update public.zamil_pi_quotes set payment_id = a ->> 'payment_id' where id = q.id;
    insert into public.zamil_pi_payments (payment_id, uid, quote_id, item, amount_pi, network, status)
    values (a ->> 'payment_id', v_uid, q.id, q.item, q.amount_pi, a ->> 'network', 'approved')
    on conflict (payment_id) do nothing;
    return jsonb_build_object('ok', true, 'item', q.item);

  elsif p_action = 'payment_complete' then
    select * into p from public.zamil_pi_payments where payment_id = a ->> 'payment_id' for update;
    if not found or p.uid <> v_uid then return jsonb_build_object('ok', false, 'error', 'unknown_payment'); end if;
    if p.status = 'completed' then
      select * into u from public.zamil_pi_users where uid = v_uid;
      return jsonb_build_object('ok', true, 'already', true, 'item', p.item, 'user', public.zamil_pi_user_json(u));
    end if;
    update public.zamil_pi_payments set status = 'completed', txid = a ->> 'txid', completed_at = now() where payment_id = p.payment_id;
    select * into u from public.zamil_pi_users where uid = v_uid for update;
    if p.item = 'images' then
      update public.zamil_pi_users set
        extra_images = case when extra_images_until > now() then extra_images else 0 end + 50,
        extra_images_until = greatest(coalesce(extra_images_until, now()), now()) + interval '30 days'
      where uid = v_uid returning * into u;
    else
      v_days := case p.item when 'weekly' then 7 else 30 end;
      if public.zamil_pi_tier(u) = p.item then
        -- Same pass: extend from its current end.
        update public.zamil_pi_users set
          plan_until = plan_until + make_interval(days => v_days),
          video_credits = video_credits + case when p.item = 'pro' then 1 else 0 end
        where uid = v_uid returning * into u;
      else
        -- New or higher pass: starts now.
        update public.zamil_pi_users set
          plan = p.item,
          plan_until = now() + make_interval(days => v_days),
          video_credits = case when p.item = 'pro' then 1 else 0 end,
          expiry_notified_for = null
        where uid = v_uid returning * into u;
      end if;
    end if;
    return jsonb_build_object('ok', true, 'item', p.item, 'user', public.zamil_pi_user_json(u));

  elsif p_action = 'payment_cancel' then
    update public.zamil_pi_payments set status = 'cancelled'
      where payment_id = a ->> 'payment_id' and uid = v_uid and status = 'approved';
    update public.zamil_pi_quotes set payment_id = null where payment_id = a ->> 'payment_id' and uid = v_uid;
    return jsonb_build_object('ok', true);

  elsif p_action = 'payments_list' then
    return coalesce((select jsonb_agg(jsonb_build_object('item', item, 'amount_pi', amount_pi, 'status', status, 'created_at', created_at) order by created_at desc)
      from (select * from public.zamil_pi_payments where uid = v_uid order by created_at desc limit 20) t), '[]'::jsonb);

  elsif p_action = 'chats_pull' then
    return coalesce((select jsonb_agg(data order by updated_at desc) from (
      select data, updated_at from public.zamil_pi_chats where uid = v_uid and updated_at > coalesce((a ->> 'since')::bigint, 0) order by updated_at desc limit 300) t), '[]'::jsonb);

  elsif p_action = 'chats_push' then
    insert into public.zamil_pi_chats (uid, chat_id, data, bytes, updated_at)
    select v_uid, x ->> 'id', x, octet_length(x::text), coalesce((x ->> 'updatedAt')::bigint, 0)
    from jsonb_array_elements(coalesce(a -> 'chats', '[]'::jsonb)) x
    where octet_length(x::text) <= 1900000 and x ->> 'id' is not null
    on conflict (uid, chat_id) do update set data = excluded.data, bytes = excluded.bytes, updated_at = excluded.updated_at
      where public.zamil_pi_chats.updated_at <= excluded.updated_at;
    perform public.zamil_pi_trim_chats(v_uid, a -> 'caps');
    return jsonb_build_object('ok', true);

  elsif p_action = 'chats_patch' then
    -- Each item: {id, meta (chat without messages), order (message ids), messages (only changed ones)}.
    -- Messages not sent are taken from the stored copy; if one is missing there, the
    -- client is asked to send that chat in full.
    for c in select value from jsonb_array_elements(coalesce(a -> 'chats', '[]'::jsonb)) loop
      continue when c ->> 'id' is null;
      select data into v_old from public.zamil_pi_chats where uid = v_uid and chat_id = c ->> 'id';
      select count(*) filter (where coalesce(n.m, o.m) is null),
             jsonb_agg(coalesce(n.m, o.m) order by ids.ord) filter (where coalesce(n.m, o.m) is not null)
        into v_missing, v_msgs
        from jsonb_array_elements_text(coalesce(c -> 'order', '[]'::jsonb)) with ordinality ids(id, ord)
        left join lateral (select m from jsonb_array_elements(coalesce(c -> 'messages', '[]'::jsonb)) m where m ->> 'id' = ids.id limit 1) n on true
        left join lateral (select m from jsonb_array_elements(coalesce(v_old -> 'messages', '[]'::jsonb)) m where m ->> 'id' = ids.id limit 1) o on true;
      if v_missing > 0 then
        v_need := v_need || to_jsonb(c ->> 'id');
        continue;
      end if;
      v_old := coalesce(c -> 'meta', '{}'::jsonb) || jsonb_build_object('id', c ->> 'id', 'messages', coalesce(v_msgs, '[]'::jsonb));
      continue when octet_length(v_old::text) > 1900000;
      insert into public.zamil_pi_chats (uid, chat_id, data, bytes, updated_at)
      values (v_uid, c ->> 'id', v_old, octet_length(v_old::text), coalesce((v_old ->> 'updatedAt')::bigint, 0))
      on conflict (uid, chat_id) do update set data = excluded.data, bytes = excluded.bytes, updated_at = excluded.updated_at
        where public.zamil_pi_chats.updated_at <= excluded.updated_at;
    end loop;
    perform public.zamil_pi_trim_chats(v_uid, a -> 'caps');
    return jsonb_build_object('ok', true, 'need_full', v_need);

  elsif p_action = 'chats_delete' then
    if a ? 'ids' then
      delete from public.zamil_pi_chats where uid = v_uid and chat_id in (select jsonb_array_elements_text(a -> 'ids'));
    else
      delete from public.zamil_pi_chats where uid = v_uid;
    end if;
    return jsonb_build_object('ok', true);

  elsif p_action = 'state_get' then
    return (select jsonb_build_object('memories', memories, 'projects', projects) from public.zamil_pi_state where uid = v_uid);

  elsif p_action = 'state_put' then
    insert into public.zamil_pi_state (uid, memories, projects, updated_at)
    values (v_uid, coalesce(a -> 'memories', '[]'::jsonb), coalesce(a -> 'projects', '[]'::jsonb), now())
    on conflict (uid) do update set memories = excluded.memories, projects = excluded.projects, updated_at = now();
    return jsonb_build_object('ok', true);

  elsif p_action = 'expiring' then
    -- Passes ending within the next N hours whose owners weren't reminded yet.
    return coalesce((select jsonb_agg(jsonb_build_object('uid', uid, 'plan', plan, 'plan_until', plan_until)) from (
      select uid, plan, plan_until from public.zamil_pi_users
      where notify and plan <> 'free' and plan_until > now()
        and plan_until < now() + make_interval(hours => coalesce((a ->> 'hours')::integer, 48))
        and (expiry_notified_for is distinct from plan_until)
      limit 256) t), '[]'::jsonb);

  elsif p_action = 'expiry_notified' then
    update public.zamil_pi_users set expiry_notified_for = plan_until
      where uid in (select jsonb_array_elements_text(a -> 'uids'));
    return jsonb_build_object('ok', true);

  elsif p_action = 'chat_gate' then
    -- One call per chat message: burst limit, daily message quota, and (optionally) an advanced answer.
    select * into u from public.zamil_pi_users where uid = v_uid;
    if not found then return jsonb_build_object('ok', false, 'error', 'no_user'); end if;
    insert into public.zamil_pi_rate as t (key, window_start, count) values ('chat:' || v_uid, now(), 1)
      on conflict (key) do update set
        count = case when t.window_start < now() - make_interval(secs => coalesce((a ->> 'window_s')::integer, 60)) then 1 else t.count + 1 end,
        window_start = case when t.window_start < now() - make_interval(secs => coalesce((a ->> 'window_s')::integer, 60)) then now() else t.window_start end
      returning count, window_start into v_count, v_start;
    if v_count > coalesce((a ->> 'rate')::integer, 20) then
      return jsonb_build_object('ok', false, 'error', 'rate_limited',
        'retry_after', greatest(1, ceil(extract(epoch from (v_start + make_interval(secs => coalesce((a ->> 'window_s')::integer, 60)) - now())))::integer));
    end if;
    v_tier := public.zamil_pi_tier(u);
    v_limit := coalesce((a -> 'limits' -> v_tier ->> 'message')::integer, 0);
    r := public.zamil_quota_use('pi:' || v_uid, 'message', 1, v_limit) || jsonb_build_object('tier', v_tier);
    if (r ->> 'ok')::boolean and coalesce((a ->> 'smart')::boolean, false) then
      r := r || jsonb_build_object('smart', (public.zamil_quota_use('pi:' || v_uid, 'smart', 1,
        coalesce((a -> 'limits' -> v_tier ->> 'smart')::integer, 0)) ->> 'ok')::boolean);
    end if;
    return r;

  elsif p_action = 'kv_get' then
    return (select jsonb_build_object('value', value, 'age_s', extract(epoch from now() - updated_at)) from public.zamil_pi_kv where key = a ->> 'key');

  elsif p_action = 'kv_put' then
    insert into public.zamil_pi_kv (key, value, updated_at) values (a ->> 'key', a -> 'value', now())
      on conflict (key) do update set value = excluded.value, updated_at = now();
    return jsonb_build_object('ok', true);

  elsif p_action = 'cleanup' then
    -- Daily housekeeping (cron): old counters, unused quotes, stale rate windows.
    delete from public.zamil_usage where day < (now() at time zone 'Africa/Cairo')::date - 35;
    get diagnostics v_count = row_count;
    r := jsonb_build_object('usage', v_count);
    delete from public.zamil_pi_quotes zq where zq.payment_id is null and zq.expires_at < now() - interval '1 day'
      and not exists (select 1 from public.zamil_pi_payments zp where zp.quote_id = zq.id);
    get diagnostics v_count = row_count;
    r := r || jsonb_build_object('quotes', v_count);
    delete from public.zamil_pi_rate where window_start < now() - interval '1 hour';
    get diagnostics v_count = row_count;
    return r || jsonb_build_object('rate', v_count, 'db_bytes', pg_database_size(current_database()),
      'chat_bytes', (select coalesce(sum(bytes), 0) from public.zamil_pi_chats));
  end if;

  raise exception 'unknown action %', p_action;
end $$;

revoke all on function public.zamil_pi_call(text, text, jsonb) from public;
grant execute on function public.zamil_pi_call(text, text, jsonb) to anon, authenticated;
