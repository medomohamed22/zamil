-- Daily cleanup also drops approval cards older than a day (they expire after 30 minutes).
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.zamil_pi_call(text,text,jsonb)'::regprocedure);
  if position('approval:%' in d) = 0 then
    d := replace(d, $r$    delete from public.zamil_pi_rate where window_start < now() - interval '1 hour';$r$,
      $r$    delete from public.zamil_pi_kv where key like 'approval:%' and updated_at < now() - interval '1 day';
    delete from public.zamil_pi_rate where window_start < now() - interval '1 hour';$r$);
    execute d;
  end if;
end $do$;
revoke all on function public.zamil_pi_call(text, text, jsonb) from public;
grant execute on function public.zamil_pi_call(text, text, jsonb) to anon, authenticated;
