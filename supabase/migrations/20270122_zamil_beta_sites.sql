-- Test edition: other sites a person connects by themselves (remote MCP servers).
-- auth holds the address, sign-in details and tokens, scrambled by the web server (AES-GCM); this database can't read it.
create table if not exists zamil_beta.sites (
  id text primary key,
  uid text not null references zamil_beta.accounts (uid) on delete cascade,
  name text not null,
  host text not null,
  -- One connection per address and person (a fingerprint: the address itself may contain a key).
  url_mark text not null,
  -- signin | key | none: what it asks for. status: new (not agreed yet) | connected | expired
  needs text not null default 'signin',
  status text not null default 'new',
  auth text not null,
  state_mark text unique,
  state_at timestamptz,
  tools jsonb not null default '[]'::jsonb,
  notes text not null default '',
  tools_at timestamptz,
  -- Ask before everything that isn't only reading (true), or only before deleting (false).
  ask boolean not null default true,
  -- "tool:fingerprint of its definition" the person always allows.
  allowed text[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (uid, url_mark)
);
alter table zamil_beta.sites enable row level security;
revoke all on zamil_beta.sites from public, anon, authenticated;

create or replace function public.zamil_beta_sites(p_secret text, p_action text, a jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare v_uid text := a ->> 'uid'; x zamil_beta.sites;
begin
  perform zamil_beta.check_secret(p_secret);
  if v_uid is null then raise exception 'no uid'; end if;

  if p_action = 'list' then
    return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'host', s.host, 'needs', s.needs, 'status', s.status, 'ask', s.ask,
      'tools', jsonb_array_length(s.tools), 'allowed', cardinality(s.allowed)) order by s.created_at) from zamil_beta.sites s where s.uid = v_uid), '[]'::jsonb);

  elsif p_action = 'get' then
    return (select to_jsonb(s) - 'state_mark' - 'state_at' from zamil_beta.sites s where s.uid = v_uid and s.id = a ->> 'id');

  elsif p_action = 'add' then
    select * into x from zamil_beta.sites s where s.uid = v_uid and s.url_mark = a ->> 'url_mark' for update;
    if found then
      update zamil_beta.sites set needs = a ->> 'needs', name = coalesce(nullif(a ->> 'name', ''), name), auth = case when x.status = 'connected' then auth else a ->> 'auth' end where id = x.id returning * into x;
    else
      if (select count(*) from zamil_beta.sites s where s.uid = v_uid) >= 10 then
        delete from zamil_beta.sites s where s.id = (select id from zamil_beta.sites where uid = v_uid and status = 'new' order by created_at limit 1);
        if not found then return jsonb_build_object('ok', false, 'error', 'too_many'); end if;
      end if;
      insert into zamil_beta.sites (id, uid, name, host, url_mark, needs, auth)
        values (a ->> 'id', v_uid, left(a ->> 'name', 60), left(a ->> 'host', 200), a ->> 'url_mark', a ->> 'needs', a ->> 'auth') returning * into x;
    end if;
    return jsonb_build_object('ok', true, 'id', x.id, 'status', x.status, 'name', x.name);

  elsif p_action = 'begin' then
    update zamil_beta.sites set auth = a ->> 'auth', state_mark = a ->> 'state_mark', state_at = now() where id = a ->> 'id' and uid = v_uid;
    return jsonb_build_object('ok', found);

  elsif p_action = 'take_state' then
    -- Once only, by the same person, within 15 minutes.
    update zamil_beta.sites set state_mark = null where uid = v_uid and state_mark = a ->> 'state_mark' and state_at > now() - interval '15 minutes' returning * into x;
    if not found then return null; end if;
    return to_jsonb(x) - 'state_mark' - 'state_at';

  elsif p_action = 'save' then
    update zamil_beta.sites set
      auth = coalesce(a ->> 'auth', auth), status = coalesce(a ->> 'status', status),
      tools = coalesce(a -> 'tools', tools), notes = coalesce(left(a ->> 'notes', 4000), notes),
      tools_at = case when a ? 'tools' then now() else tools_at end,
      ask = coalesce((a ->> 'ask')::boolean, ask),
      allowed = case when a ? 'allow' then (select array_agg(distinct v) from unnest(allowed || (a ->> 'allow')) v) when (a ->> 'forget')::boolean then '{}' else allowed end
      where id = a ->> 'id' and uid = v_uid;
    return jsonb_build_object('ok', found);

  elsif p_action = 'remove' then
    delete from zamil_beta.sites where id = a ->> 'id' and uid = v_uid;
    return jsonb_build_object('ok', found);
  end if;
  raise exception 'unknown action %', p_action;
end $f$;
revoke all on function public.zamil_beta_sites(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.zamil_beta_sites(text, text, jsonb) to anon;
