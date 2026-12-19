-- Signed-out tokens (kv 'revoked:<sid>') are kept 31 days: tokens last 30.
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.zamil_pi_call(text,text,jsonb)'::regprocedure);
  if position('revoked:%' in d) = 0 then
    d := replace(d, $r$    delete from public.zamil_pi_kv where key like 'approval:%' and updated_at < now() - interval '1 day';$r$,
      $r$    delete from public.zamil_pi_kv where key like 'approval:%' and updated_at < now() - interval '1 day';
    delete from public.zamil_pi_kv where key like 'revoked:%' and updated_at < now() - interval '31 days';$r$);
    execute d;
  end if;
end $do$;
revoke all on function public.zamil_pi_call(text, text, jsonb) from public;
grant execute on function public.zamil_pi_call(text, text, jsonb) to anon, authenticated;
