-- Stop flags for app replies (kv 'stop:<runId>') only matter for minutes.
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.zamil_pi_call(text,text,jsonb)'::regprocedure);
  if position('stop:%' in d) = 0 then
    d := replace(d, $r$    delete from public.zamil_pi_kv where key like 'revoked:%' and updated_at < now() - interval '31 days';$r$,
      $r$    delete from public.zamil_pi_kv where key like 'revoked:%' and updated_at < now() - interval '31 days';
    delete from public.zamil_pi_kv where key like 'stop:%' and updated_at < now() - interval '1 day';$r$);
    execute d;
  end if;
end $do$;
revoke all on function public.zamil_pi_call(text, text, jsonb) from public;
grant execute on function public.zamil_pi_call(text, text, jsonb) to anon, authenticated;
