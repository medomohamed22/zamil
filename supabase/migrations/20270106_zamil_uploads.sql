-- Private bucket for files on their way to the AI (see functions/zamil-upload), and the
-- small records about them ("upl:"), kept two days.
insert into storage.buckets (id, name, public, file_size_limit) values ('zamil-uploads', 'zamil-uploads', false, 41943040) on conflict (id) do nothing;

do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.zamil_agent_call(text,text,jsonb)'::regprocedure);
  if position('upl:%' in d) > 0 then return; end if;
  n := replace(d, $r$    delete from public.zamil_events where day < current_date - 90;$r$, $r$    delete from public.zamil_events where day < current_date - 90;
    delete from public.zamil_pi_kv where key like 'upl:%' and updated_at < now() - interval '2 days';$r$);
  if n = d then raise exception 'uploads: cleanup not found'; end if;
  execute n;
end $do$;
revoke all on function public.zamil_agent_call(text, text, jsonb) from public;
grant execute on function public.zamil_agent_call(text, text, jsonb) to anon, authenticated;
