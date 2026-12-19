-- Zamil on Pi Network: users keyed by the app-specific Pi uid, paid passes,
-- price quotes, payments, chat sync. Accessed only through zamil_pi_call()
-- (security definer, guarded by the Vault secret) from our server.

alter table public.zamil_usage drop constraint if exists zamil_usage_kind_check;
alter table public.zamil_usage add constraint zamil_usage_kind_check check (kind in ('message', 'image', 'video', 'code', 'smart'));

create table if not exists public.zamil_pi_users (
  uid text primary key check (char_length(uid) between 1 and 100),
  username text,
  network text,
  plan text not null default 'free' check (plan in ('free', 'weekly', 'plus', 'pro')),
  plan_until timestamptz,
  video_credits integer not null default 0 check (video_credits >= 0),
  extra_images integer not null default 0 check (extra_images >= 0),
  extra_images_until timestamptz,
  notify boolean not null default false,
  expiry_notified_for timestamptz,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create table if not exists public.zamil_pi_quotes (
  id text primary key,
  uid text not null references public.zamil_pi_users (uid) on delete cascade,
  item text not null check (item in ('weekly', 'plus', 'pro', 'images')),
  usd numeric(10, 2) not null,
  pi_price_usd numeric(18, 8) not null,
  amount_pi numeric(18, 7) not null check (amount_pi > 0),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  payment_id text unique
);
create index if not exists zamil_pi_quotes_uid_idx on public.zamil_pi_quotes (uid, created_at desc);

create table if not exists public.zamil_pi_payments (
  payment_id text primary key,
  uid text not null references public.zamil_pi_users (uid) on delete cascade,
  quote_id text references public.zamil_pi_quotes (id),
  item text not null,
  amount_pi numeric(18, 7) not null,
  network text,
  status text not null check (status in ('approved', 'completed', 'cancelled')),
  txid text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists zamil_pi_payments_uid_idx on public.zamil_pi_payments (uid, created_at desc);

create table if not exists public.zamil_pi_chats (
  uid text not null references public.zamil_pi_users (uid) on delete cascade,
  chat_id text not null check (char_length(chat_id) between 1 and 80),
  data jsonb not null,
  bytes integer not null default 0 check (bytes <= 2000000),
  updated_at bigint not null,
  primary key (uid, chat_id)
);

create table if not exists public.zamil_pi_state (
  uid text primary key references public.zamil_pi_users (uid) on delete cascade,
  memories jsonb not null default '[]'::jsonb,
  projects jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.zamil_pi_users enable row level security;
alter table public.zamil_pi_quotes enable row level security;
alter table public.zamil_pi_payments enable row level security;
alter table public.zamil_pi_chats enable row level security;
alter table public.zamil_pi_state enable row level security;
revoke all on table public.zamil_pi_users, public.zamil_pi_quotes, public.zamil_pi_payments, public.zamil_pi_chats, public.zamil_pi_state from anon, authenticated;

create or replace function public.zamil_pi_tier(u public.zamil_pi_users)
returns text language sql stable as $$
  select case when u.plan <> 'free' and u.plan_until > now() then u.plan else 'free' end;
$$;

create or replace function public.zamil_pi_user_json(u public.zamil_pi_users)
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'uid', u.uid, 'username', u.username, 'tier', public.zamil_pi_tier(u),
    'plan', u.plan, 'plan_until', u.plan_until,
    'video_credits', case when public.zamil_pi_tier(u) = 'pro' then u.video_credits else 0 end,
    'extra_images', case when u.extra_images_until > now() then u.extra_images else 0 end,
    'extra_images_until', u.extra_images_until, 'notify', u.notify
  );
$$;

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
      select data, updated_at from public.zamil_pi_chats where uid = v_uid order by updated_at desc limit 300) t), '[]'::jsonb);

  elsif p_action = 'chats_push' then
    insert into public.zamil_pi_chats (uid, chat_id, data, bytes, updated_at)
    select v_uid, x ->> 'id', x, octet_length(x::text), coalesce((x ->> 'updatedAt')::bigint, 0)
    from jsonb_array_elements(coalesce(a -> 'chats', '[]'::jsonb)) x
    where octet_length(x::text) <= 1900000 and x ->> 'id' is not null
    on conflict (uid, chat_id) do update set data = excluded.data, bytes = excluded.bytes, updated_at = excluded.updated_at
      where public.zamil_pi_chats.updated_at <= excluded.updated_at;
    return jsonb_build_object('ok', true);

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
  end if;

  raise exception 'unknown action %', p_action;
end $$;

revoke all on function public.zamil_pi_call(text, text, jsonb) from public;
grant execute on function public.zamil_pi_call(text, text, jsonb) to anon, authenticated;
revoke all on function public.zamil_pi_tier(public.zamil_pi_users) from public, anon, authenticated;
revoke all on function public.zamil_pi_user_json(public.zamil_pi_users) from public, anon, authenticated;
