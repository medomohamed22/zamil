-- The free plan becomes a one-time trial: a lifetime count of messages
-- (zamil_pi_users.free_used) instead of a daily allowance. Paid plans stay daily.
alter table public.zamil_pi_users add column if not exists free_used integer not null default 0;

do $do$
declare d text;
begin
  d := pg_get_functiondef('public.zamil_pi_call(text,text,jsonb)'::regprocedure);
  if position('free_used' in d) = 0 then
    d := replace(d,
      $r$    r := public.zamil_quota_use('pi:' || v_uid, 'message', 1, v_limit) || jsonb_build_object('tier', v_tier);$r$,
      $r$    if v_tier = 'free' then
      update public.zamil_pi_users set free_used = free_used + 1
        where uid = v_uid and free_used < v_limit
        returning free_used into v_count;
      if v_count is null then
        return jsonb_build_object('ok', false, 'used', u.free_used, 'limit', v_limit, 'tier', 'free', 'trial', true);
      end if;
      return jsonb_build_object('ok', true, 'used', v_count, 'limit', v_limit, 'tier', 'free', 'trial', true);
    end if;
    r := public.zamil_quota_use('pi:' || v_uid, 'message', 1, v_limit) || jsonb_build_object('tier', v_tier);$r$);
    d := replace(d,
      $r$    return jsonb_build_object('user', public.zamil_pi_user_json(u), 'used', public.zamil_quota_status('pi:' || v_uid));$r$,
      $r$    return jsonb_build_object('user', public.zamil_pi_user_json(u), 'used',
      public.zamil_quota_status('pi:' || v_uid)
        || case when public.zamil_pi_tier(u) = 'free' then jsonb_build_object('message', u.free_used) else '{}'::jsonb end);$r$);
    execute d;
  end if;
end $do$;
revoke all on function public.zamil_pi_call(text, text, jsonb) from public;
grant execute on function public.zamil_pi_call(text, text, jsonb) to anon, authenticated;
