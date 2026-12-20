-- Android app: phones registered for push notifications (Firebase), and a
-- single-chat read used when the server finishes a reply after the app left.
create table if not exists public.zamil_pi_devices (
  token text primary key,
  uid text not null references public.zamil_pi_users(uid) on delete cascade,
  platform text not null default 'android',
  lang text not null default 'en',
  updated_at timestamptz not null default now()
);
create index if not exists zamil_pi_devices_uid on public.zamil_pi_devices(uid);
alter table public.zamil_pi_devices enable row level security;
revoke all on public.zamil_pi_devices from anon, authenticated;

do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.zamil_pi_call(text,text,jsonb)'::regprocedure);
  if position('''device_put''' in d) > 0 then return; end if;
  n := replace(d, $r$  elsif p_action = 'kv_put' then$r$, $r$  elsif p_action = 'device_put' then
    -- A token belongs to one account at a time (a phone that signs in as someone else moves).
    insert into public.zamil_pi_devices (token, uid, platform, lang, updated_at)
    values (a ->> 'token', v_uid, coalesce(a ->> 'platform', 'android'), coalesce(a ->> 'lang', 'en'), now())
    on conflict (token) do update set uid = excluded.uid, platform = excluded.platform, lang = excluded.lang, updated_at = now();
    -- At most 10 phones per account (oldest dropped).
    delete from public.zamil_pi_devices where uid = v_uid and token in (
      select token from public.zamil_pi_devices where uid = v_uid order by updated_at desc offset 10);
    return jsonb_build_object('ok', true);

  elsif p_action = 'device_del' then
    delete from public.zamil_pi_devices where token = a ->> 'token' and (v_uid is null or uid = v_uid);
    return jsonb_build_object('ok', true);

  elsif p_action = 'devices_get' then
    return coalesce((select jsonb_agg(jsonb_build_object('token', token, 'uid', uid, 'lang', lang)) from public.zamil_pi_devices
      where uid in (select jsonb_array_elements_text(a -> 'uids'))), '[]'::jsonb);

  elsif p_action = 'chat_get' then
    return (select data from public.zamil_pi_chats where uid = v_uid and chat_id = a ->> 'id');

  elsif p_action = 'kv_put' then$r$);
  if n = d then raise exception 'app devices: kv_put not found'; end if;
  execute n;
end $do$;
revoke all on function public.zamil_pi_call(text, text, jsonb) from public;
grant execute on function public.zamil_pi_call(text, text, jsonb) to anon, authenticated;
