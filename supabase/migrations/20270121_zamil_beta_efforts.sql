-- Test edition: how hard each model thinks, for each person ({"opus": "high"}; a model that isn't named decides by itself).
alter table zamil_beta.accounts add column if not exists efforts jsonb not null default '{}'::jsonb;
do $do$
declare d text; was text; p text[];
begin
  d := pg_get_functiondef('zamil_beta.account_state(text)'::regprocedure);
  was := d;
  d := replace(d, '''models'', to_jsonb(x.models), ''hide''', '''models'', to_jsonb(x.models), ''efforts'', x.efforts, ''hide''');
  if d = was then raise exception 'account_state: text not found'; end if;
  execute d;

  d := pg_get_functiondef('public.zamil_beta_call(text,text,jsonb)'::regprocedure);
  foreach p slice 1 in array array[
    ['''models'', to_jsonb(z.models), ''hide''', '''models'', to_jsonb(z.models), ''efforts'', z.efforts, ''hide'''],
    ['(uid, login, hash, owner, limit_micros, models, hide_names,', '(uid, login, hash, owner, limit_micros, models, efforts, hide_names,'],
    ['array(select jsonb_array_elements_text(a -> ''models'')),' || chr(10), 'array(select jsonb_array_elements_text(a -> ''models'')), coalesce(a -> ''efforts'', ''{}''::jsonb),' || chr(10)],
    ['else models end,' || chr(10), 'else models end,' || chr(10) || '      efforts = coalesce(a -> ''efforts'', efforts),' || chr(10)]
  ] loop
    was := d;
    d := replace(d, p[1], p[2]);
    if d = was then raise exception 'zamil_beta_call: text not found: %', p[1]; end if;
  end loop;
  execute d;
end $do$;
