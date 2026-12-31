-- Test edition: a person's saved brand (logo as drawing code, colours, contact details), and lessons learned from disliked replies.
create table if not exists zamil_beta.brands (
  uid text primary key references zamil_beta.accounts (uid) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists zamil_beta.lessons (
  id text primary key,
  quality_id text,
  report jsonb not null default '{}'::jsonb,
  lesson text not null default '',
  -- proposed: waits for the owner | active: part of the instructions | off
  status text not null default 'proposed',
  created_at timestamptz not null default now()
);
alter table zamil_beta.brands enable row level security;
alter table zamil_beta.lessons enable row level security;
revoke all on zamil_beta.brands, zamil_beta.lessons from public, anon, authenticated;

create or replace function public.zamil_beta_extra(p_secret text, p_action text, a jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare v_uid text := a ->> 'uid';
begin
  perform zamil_beta.check_secret(p_secret);
  if p_action = 'brand_get' then
    return (select data from zamil_beta.brands where uid = v_uid);
  elsif p_action = 'brand_brief' then
    return (select data - 'logo' from zamil_beta.brands where uid = v_uid);
  elsif p_action = 'brand_put' then
    if v_uid is null or pg_column_size(a -> 'data') > 900000 then return jsonb_build_object('ok', false); end if;
    insert into zamil_beta.brands as b (uid, data) values (v_uid, a -> 'data') on conflict (uid) do update set data = excluded.data, updated_at = now();
    return jsonb_build_object('ok', true);
  elsif p_action = 'brand_clear' then
    delete from zamil_beta.brands where uid = v_uid;
    return jsonb_build_object('ok', found);
  elsif p_action = 'lesson_add' then
    insert into zamil_beta.lessons (id, quality_id, report, lesson) values (a ->> 'id', a ->> 'quality_id', coalesce(a -> 'report', '{}'::jsonb), left(coalesce(a ->> 'lesson', ''), 400)) on conflict (id) do nothing;
    return jsonb_build_object('ok', true);
  elsif p_action = 'lesson_list' then
    return coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at desc) from (select * from zamil_beta.lessons order by created_at desc limit 100) l), '[]'::jsonb);
  elsif p_action = 'lesson_active' then
    return coalesce((select jsonb_agg(l.lesson order by l.created_at) from (select lesson, created_at from zamil_beta.lessons where status = 'active' and lesson <> '' order by created_at desc limit 30) l), '[]'::jsonb);
  elsif p_action = 'lesson_set' then
    if a ->> 'status' not in ('proposed', 'active', 'off') then raise exception 'bad status'; end if;
    update zamil_beta.lessons set status = a ->> 'status', lesson = left(coalesce(a ->> 'lesson', lesson), 400) where id = a ->> 'id';
    return jsonb_build_object('ok', found);
  elsif p_action = 'lesson_delete' then
    delete from zamil_beta.lessons where id = a ->> 'id';
    return jsonb_build_object('ok', found);
  end if;
  raise exception 'unknown action %', p_action;
end $f$;
revoke all on function public.zamil_beta_extra(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.zamil_beta_extra(text, text, jsonb) to anon;
