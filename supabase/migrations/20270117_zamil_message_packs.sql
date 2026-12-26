-- Message packs: extra chat messages used after the day's messages, valid 30 days from the last purchase.
alter table public.zamil_pi_users
  add column if not exists extra_messages integer not null default 0 check (extra_messages >= 0),
  add column if not exists extra_messages_until timestamptz;

alter table public.zamil_pi_quotes drop constraint if exists zamil_pi_quotes_item_check;
alter table public.zamil_pi_quotes add constraint zamil_pi_quotes_item_check
  check (item in ('weekly', 'plus', 'pro', 'images', 'msgs50', 'msgs150', 'msgs400'));

create or replace function public.zamil_pi_user_json(u public.zamil_pi_users)
returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object(
    'uid', u.uid, 'username', u.username, 'tier', public.zamil_pi_tier(u),
    'plan', u.plan, 'plan_until', u.plan_until,
    'video_credits', case when public.zamil_pi_tier(u) = 'pro' then u.video_credits else 0 end,
    'extra_images', case when u.extra_images_until > now() then u.extra_images else 0 end,
    'extra_images_until', u.extra_images_until,
    'extra_messages', case when u.extra_messages_until > now() then u.extra_messages else 0 end,
    'extra_messages_until', u.extra_messages_until, 'notify', u.notify
  );
$$;

-- Take one message from the pack; null when there is none.
create or replace function public.zamil_pack_take(p_uid text)
returns integer language sql security definer set search_path to '' as $$
  update public.zamil_pi_users set extra_messages = extra_messages - 1
    where uid = p_uid and extra_messages > 0 and extra_messages_until > now()
    returning extra_messages;
$$;
revoke all on function public.zamil_pack_take(text) from public, anon, authenticated;

-- The big function changes in four places; stop if any of them isn't found.
do $do$
declare
  d text := pg_get_functiondef('public.zamil_pi_call(text, text, jsonb)'::regprocedure);
  o text;
begin
  if position('zamil_pack_take' in d) > 0 then return; end if;

  o := d;
  d := replace(d, $a$    if p.item = 'images' then$a$, $b$    if p.item like 'msgs%' then
      update public.zamil_pi_users set
        extra_messages = case when extra_messages_until > now() then extra_messages else 0 end
          + case p.item when 'msgs50' then 50 when 'msgs150' then 150 when 'msgs400' then 400 else 0 end,
        extra_messages_until = now() + interval '30 days'
      where uid = v_uid returning * into u;
    elsif p.item = 'images' then$b$);
  if d = o then raise exception 'payment_complete not found'; end if;

  o := d;
  d := replace(d, $a$    v_limit := coalesce((a -> 'limits' -> v_tier ->> 'message')::integer, 0);
    if v_tier = 'free' then$a$, $b$    v_limit := coalesce((a -> 'limits' -> v_tier ->> 'message')::integer, 0);
    -- Without a pass, or when the pass has spent its money, the pack goes first.
    if coalesce((a ->> 'pack')::boolean, true) and (v_tier = 'free' or coalesce((a ->> 'pack_first')::boolean, false)) then
      v_count := public.zamil_pack_take(v_uid);
      if v_count is not null then
        return jsonb_build_object('ok', true, 'used', 0, 'limit', v_limit, 'tier', v_tier, 'from_pack', true, 'pack_left', v_count);
      end if;
    end if;
    if v_tier = 'free' then$b$);
  if d = o then raise exception 'chat_gate not found'; end if;

  o := d;
  d := replace(d, $a$'message', 1, v_limit) || jsonb_build_object('tier', v_tier);$a$, $b$'message', 1, v_limit) || jsonb_build_object('tier', v_tier);
    if not (r ->> 'ok')::boolean and coalesce((a ->> 'pack')::boolean, true) then
      v_count := public.zamil_pack_take(v_uid);
      if v_count is not null then
        return r || jsonb_build_object('ok', true, 'from_pack', true, 'pack_left', v_count);
      end if;
    end if;$b$);
  if d = o then raise exception 'chat_gate quota not found'; end if;

  o := d;
  d := replace(d, $a$    return (select jsonb_build_object(
        'd7',$a$, $b$    return (select jsonb_build_object(
        'tier', public.zamil_pi_tier(u),
        -- What packs earned and cost in the last month.
        'pack_usd', (select coalesce(sum(zq.usd), 0) from public.zamil_pi_payments zp join public.zamil_pi_quotes zq on zq.id = zp.quote_id
          where zp.uid = v_uid and zp.status = 'completed' and zp.item like 'msgs%' and zp.completed_at > now() - interval '31 days'),
        'pack30', (select coalesce(sum(x.micros), 0) from public.zamil_spend x where x.subject = 'pack:' || v_uid and x.day > td.d - 31),
        'd7',$b$);
  if d = o then raise exception 'spend_status not found'; end if;

  execute d;
end $do$;

do $do$
declare
  d text := pg_get_functiondef('public.zamil_account_wipe(text)'::regprocedure);
  o text := d;
begin
  if position('pack:' in d) > 0 then return; end if;
  d := replace(d, 'delete from public.zamil_spend where subject = p_uid;', 'delete from public.zamil_spend where subject in (p_uid, ''pack:'' || p_uid);');
  if d = o then raise exception 'account_wipe not found'; end if;
  execute d;
end $do$;
