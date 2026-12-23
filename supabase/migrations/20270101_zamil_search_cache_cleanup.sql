-- The shared one-hour search cache lives in zamil_pi_kv; drop old entries in the daily cleanup.
do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.zamil_pi_call(text,text,jsonb)'::regprocedure);
  if position('''search:%''' in d) > 0 then return; end if;
  n := replace(d, $r$    delete from public.zamil_spend where day < current_date - 120;$r$, $r$    delete from public.zamil_spend where day < current_date - 120;
    delete from public.zamil_pi_kv where key like 'search:%' and updated_at < now() - interval '2 hours';$r$);
  if n = d then raise exception 'search cleanup: anchor not found'; end if;
  execute n;
end $do$;
revoke all on function public.zamil_pi_call(text, text, jsonb) from public;
grant execute on function public.zamil_pi_call(text, text, jsonb) to anon, authenticated;
