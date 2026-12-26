-- "Delete my account": everything of one user goes. What stays has no name: a one-way mark of the
-- account (so the free trial isn't given again and old sign-ins stop working) and the Pi total it paid.
create table if not exists public.zamil_deleted (
  mark text primary key,
  free_used integer not null default 0,
  payments integer not null default 0,
  paid_pi numeric not null default 0,
  at timestamptz not null default now()
);
alter table public.zamil_deleted enable row level security;
revoke all on public.zamil_deleted from anon, authenticated;

create or replace function public.zamil_account_mark(p_uid text) returns text
language sql immutable set search_path to '' as $f$ select encode(sha256(convert_to('zamil:' || p_uid, 'UTF8')), 'hex') $f$;

-- Someone who comes back doesn't start the free trial again.
create or replace function public.zamil_account_returns() returns trigger
language plpgsql set search_path to '' as $f$
begin
  new.free_used := greatest(new.free_used, coalesce((select d.free_used from public.zamil_deleted d where d.mark = public.zamil_account_mark(new.uid)), 0));
  return new;
end $f$;
drop trigger if exists zamil_account_returns on public.zamil_pi_users;
create trigger zamil_account_returns before insert on public.zamil_pi_users for each row execute function public.zamil_account_returns();

create or replace function public.zamil_account_wipe(p_uid text) returns void
language plpgsql set search_path to '' as $f$
begin
  if p_uid is null or length(p_uid) < 8 then raise exception 'bad uid'; end if;
  delete from public.zamil_tasks where uid = p_uid;
  delete from public.zamil_schedules where uid = p_uid;
  delete from public.zamil_user_skills where uid = p_uid;
  delete from public.zamil_assistants where uid = p_uid;
  delete from public.zamil_files where uid = p_uid;
  delete from public.zamil_records where uid = p_uid;
  delete from public.zamil_cards where uid = p_uid;
  delete from public.zamil_decks where uid = p_uid;
  delete from public.zamil_pages where uid = p_uid;
  delete from public.zamil_made where uid = p_uid;
  delete from public.zamil_quality where uid = p_uid;
  delete from public.zamil_events where uid = p_uid;
  delete from public.zamil_usage where subject = 'pi:' || p_uid;
  delete from public.zamil_spend where subject = p_uid;
  delete from public.zamil_pi_rate where key = 'chat:' || p_uid;
  delete from public.zamil_pi_kv where position(p_uid in key) > 0 or value ->> 'uid' = p_uid;
  delete from public.zamil_pi_payments where uid = p_uid;
  delete from public.zamil_pi_quotes where uid = p_uid;
  -- Chats, memories, projects and phones go with the user.
  delete from public.zamil_pi_users where uid = p_uid;
end $f$;

create or replace function public.zamil_account(p_action text, p_uid text, a jsonb) returns jsonb
language plpgsql set search_path to '' as $f$
declare
  u public.zamil_pi_users;
  x text;
begin
  if p_action = 'account_session' then
    -- Signed out, or signed in before the account was deleted.
    return jsonb_build_object('revoked',
      exists (select 1 from public.zamil_pi_kv k where a ->> 'sid' is not null and k.key = 'revoked:' || (a ->> 'sid'))
      or exists (select 1 from public.zamil_deleted d where d.mark = public.zamil_account_mark(p_uid) and d.at > to_timestamp((a ->> 'iat')::bigint + 1)));

  elsif p_action = 'account_uploads' then
    return coalesce((select jsonb_agg(substr(k.key, 5)) from public.zamil_pi_kv k where k.key like 'upl:%' and k.value ->> 'uid' = p_uid), '[]'::jsonb);

  elsif p_action = 'account_delete' then
    select * into u from public.zamil_pi_users where uid = p_uid for update;
    if not found then return jsonb_build_object('ok', false, 'error', 'no_user'); end if;
    -- A payment on its way must reach its owner first.
    if exists (select 1 from public.zamil_pi_payments p where p.uid = p_uid and p.status = 'approved' and p.created_at > now() - interval '1 hour') then
      return jsonb_build_object('ok', false, 'error', 'payment_open');
    end if;
    insert into public.zamil_deleted as d (mark, free_used, payments, paid_pi)
      select public.zamil_account_mark(p_uid), u.free_used, count(p.payment_id), coalesce(sum(p.amount_pi), 0)
      from public.zamil_pi_payments p where p.uid = p_uid and p.status = 'completed'
      on conflict (mark) do update set free_used = greatest(d.free_used, excluded.free_used), payments = d.payments + excluded.payments, paid_pi = d.paid_pi + excluded.paid_pi, at = now();
    perform public.zamil_account_wipe(p_uid);
    return jsonb_build_object('ok', true);

  elsif p_action = 'account_sweep' then
    -- What a reply still running at that moment may have written afterwards.
    for x in select distinct w.uid from (
        select uid from public.zamil_made union select uid from public.zamil_events union select uid from public.zamil_records union select uid from public.zamil_tasks
        union select uid from public.zamil_quality union select subject from public.zamil_spend) w
      where exists (select 1 from public.zamil_deleted d where d.mark = public.zamil_account_mark(w.uid))
        and not exists (select 1 from public.zamil_pi_users z where z.uid = w.uid)
    loop
      perform public.zamil_account_wipe(x);
    end loop;
    return jsonb_build_object('ok', true);
  end if;
  raise exception 'unknown action %', p_action;
end $f$;
revoke all on function public.zamil_account(text, text, jsonb), public.zamil_account_wipe(text), public.zamil_account_mark(text), public.zamil_account_returns() from public, anon, authenticated;

do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.zamil_agent_call(text,text,jsonb)'::regprocedure);
  if position('zamil_account(' in d) > 0 then return; end if;
  n := replace(d, $r$  elsif p_action = 'cleanup' then
$r$, $r$  elsif left(p_action, 8) = 'account_' then
    return public.zamil_account(p_action, v_uid, a);

  elsif p_action = 'cleanup' then
    perform public.zamil_account('account_sweep', null, '{}'::jsonb);
$r$);
  if n = d then raise exception 'account: cleanup not found'; end if;
  execute n;
end $do$;
revoke all on function public.zamil_agent_call(text, text, jsonb) from public;
grant execute on function public.zamil_agent_call(text, text, jsonb) to anon, authenticated;
