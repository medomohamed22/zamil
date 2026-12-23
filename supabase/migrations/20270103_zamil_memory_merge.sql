-- Saving memories from one device no longer overwrites newer ones from another:
-- the newest version of each memory wins; deletions travel as tombstones.
do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.zamil_pi_call(text,text,jsonb)'::regprocedure);
  if position('memories: newest version of each' in d) > 0 then return; end if;
  n := replace(d, $r$      coalesce((select jsonb_agg(tm.x) from jsonb_array_elements(coalesce(a -> 'memories', '[]'::jsonb)) tm(x) where not ((v_old -> 'memory') ? (tm.x ->> 'id'))), '[]'::jsonb),$r$,
$r$      -- memories: newest version of each, from this device and from the cloud (deletions travel as tombstones)
      coalesce((select jsonb_agg(z.x order by coalesce((z.x ->> 'at')::numeric, (z.x ->> 'updatedAt')::numeric, 0)) from (
        select distinct on (tm.x ->> 'id') tm.x from (
          select e.x, 1 as pri from jsonb_array_elements(coalesce(a -> 'memories', '[]'::jsonb)) e(x)
          union all
          select e.x, 2 from public.zamil_pi_state st, jsonb_array_elements(st.memories) e(x) where st.uid = v_uid
        ) tm where tm.x ->> 'id' is not null and not ((v_old -> 'memory') ? (tm.x ->> 'id'))
        order by tm.x ->> 'id', coalesce((tm.x ->> 'updatedAt')::numeric, 0) desc, tm.pri
      ) z), '[]'::jsonb),$r$);
  if n = d then raise exception 'memory merge: anchor not found'; end if;
  execute n;
end $do$;
revoke all on function public.zamil_pi_call(text, text, jsonb) from public;
grant execute on function public.zamil_pi_call(text, text, jsonb) to anon, authenticated;
