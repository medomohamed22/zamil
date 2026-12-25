-- kv_take never worked: a DELETE inside "return (with …)" is refused by PostgreSQL, and the caller
-- treated the error as "no answer yet". Browser tools waited a minute for nothing; approvals failed.
do $do$
declare d text; was text;
begin
  d := pg_get_functiondef('public.zamil_pi_call(text,text,jsonb)'::regprocedure);
  was := $r$    return (with t as (delete from public.zamil_pi_kv where key = a ->> 'key' returning value) select jsonb_build_object('value', value) from t);$r$;
  if position(was in d) > 0 then
    execute replace(d, was, $r$    delete from public.zamil_pi_kv where key = a ->> 'key' returning jsonb_build_object('value', value) into r;
    return r;$r$);
  end if;
end $do$;
