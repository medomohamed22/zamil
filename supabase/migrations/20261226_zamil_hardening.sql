-- Hardening: atomic one-use read for approval cards (kv_take) and a per-user
-- daily allowance for stashed downloads ('stash').
alter table public.zamil_usage drop constraint if exists zamil_usage_kind_check;
alter table public.zamil_usage add constraint zamil_usage_kind_check check (kind in ('message', 'image', 'video', 'code', 'smart', 'app', 'stash'));

do $do$
declare d text;
begin
  d := pg_get_functiondef('public.zamil_pi_call(text,text,jsonb)'::regprocedure);
  if position('''kv_take''' in d) = 0 then
    d := replace(d, $r$  elsif p_action = 'kv_put' then$r$,
      $r$  elsif p_action = 'kv_take' then
    -- Read and delete in one statement, so a card can only be used once.
    return (with t as (delete from public.zamil_pi_kv where key = a ->> 'key' returning value) select jsonb_build_object('value', value) from t);

  elsif p_action = 'kv_put' then$r$);
    execute d;
  end if;
end $do$;
revoke all on function public.zamil_pi_call(text, text, jsonb) from public;
grant execute on function public.zamil_pi_call(text, text, jsonb) to anon, authenticated;
