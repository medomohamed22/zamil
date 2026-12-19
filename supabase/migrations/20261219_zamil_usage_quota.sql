-- Daily usage per subject ('u:<user id>' or 'ip:<hash>') and kind; counted atomically (Cairo days).
create table if not exists public.zamil_usage (
  subject text not null check (char_length(subject) between 3 and 80),
  day date not null,
  kind text not null check (kind in ('message', 'image', 'video', 'code')),
  used integer not null default 0 check (used >= 0),
  primary key (subject, day, kind)
);
alter table public.zamil_usage enable row level security;
revoke all on table public.zamil_usage from anon, authenticated;
grant select, insert, update, delete on table public.zamil_usage to service_role;

create or replace function public.zamil_quota_use(p_subject text, p_kind text, p_amount integer, p_limit integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  d date := (now() at time zone 'Africa/Cairo')::date;
  cur integer;
begin
  if p_amount < 0 or p_amount > 20 then raise exception 'bad amount'; end if;
  insert into public.zamil_usage (subject, day, kind, used) values (p_subject, d, p_kind, 0)
    on conflict (subject, day, kind) do nothing;
  update public.zamil_usage set used = used + p_amount
    where subject = p_subject and day = d and kind = p_kind and used + p_amount <= p_limit
    returning used into cur;
  if cur is null then
    select used into cur from public.zamil_usage where subject = p_subject and day = d and kind = p_kind;
    return jsonb_build_object('ok', false, 'used', cur, 'limit', p_limit);
  end if;
  return jsonb_build_object('ok', true, 'used', cur, 'limit', p_limit);
end $$;
revoke all on function public.zamil_quota_use(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.zamil_quota_use(text, text, integer, integer) to service_role;

create or replace function public.zamil_quota_status(p_subject text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(kind, used), '{}'::jsonb)
  from public.zamil_usage where subject = p_subject and day = (now() at time zone 'Africa/Cairo')::date;
$$;
revoke all on function public.zamil_quota_status(text) from public, anon, authenticated;
grant execute on function public.zamil_quota_status(text) to service_role;
