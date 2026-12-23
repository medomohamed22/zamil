-- "My space": the user's records (expenses, weight, sales…), flashcards with spaced review,
-- and pages they published. Reached through zamil_agent_call('space', { do: … }).
create table if not exists public.zamil_records (
  id bigint generated always as identity primary key,
  uid text not null,
  list text not null,
  at date not null,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists zamil_records_list on public.zamil_records (uid, list, at desc, id desc);

create table if not exists public.zamil_decks (
  id text primary key,
  uid text not null,
  name text not null,
  created_at timestamptz not null default now(),
  unique (uid, name)
);
create table if not exists public.zamil_cards (
  id bigint generated always as identity primary key,
  deck_id text not null references public.zamil_decks (id) on delete cascade,
  uid text not null,
  q text not null,
  answer text not null,
  due date not null default (now() at time zone 'Africa/Cairo')::date,
  gap integer not null default 0,
  ease real not null default 2.5,
  seen integer not null default 0,
  lapses integer not null default 0
);
create index if not exists zamil_cards_deck on public.zamil_cards (deck_id, due);
create index if not exists zamil_cards_uid on public.zamil_cards (uid, due);

create table if not exists public.zamil_pages (
  id text primary key,
  uid text not null,
  title text not null,
  html text not null,
  views integer not null default 0,
  reports integer not null default 0,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists zamil_pages_uid on public.zamil_pages (uid);
create table if not exists public.zamil_page_reports (
  page_id text not null references public.zamil_pages (id) on delete cascade,
  who text not null,
  reason text not null default '',
  created_at timestamptz not null default now(),
  primary key (page_id, who)
);

alter table public.zamil_records enable row level security;
alter table public.zamil_decks enable row level security;
alter table public.zamil_cards enable row level security;
alter table public.zamil_pages enable row level security;
alter table public.zamil_page_reports enable row level security;
revoke all on public.zamil_records, public.zamil_decks, public.zamil_cards, public.zamil_pages, public.zamil_page_reports from anon, authenticated;

create or replace function public.zamil_space(p_uid text, a jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_do text := a ->> 'do';
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_n integer;
  v_id text := a ->> 'id';
  v_ids jsonb;
begin
  if v_do = 'lists' then
    return coalesce((select jsonb_agg(jsonb_build_object('name', l.list, 'n', l.n, 'last', l.last, 'fields',
        (select coalesce(jsonb_agg(k.key order by k.c desc, k.key), '[]'::jsonb) from (
          select x.key, count(*) c from (select r.data from public.zamil_records r where r.uid = p_uid and r.list = l.list order by r.at desc, r.id desc limit 30) d, jsonb_object_keys(d.data) x(key) group by x.key limit 12) k)) order by l.last desc)
      from (select r.list, count(*) n, max(r.at) last from public.zamil_records r where r.uid = p_uid group by r.list order by max(r.at) desc limit 30) l), '[]'::jsonb);

  elsif v_do = 'summary' then
    return jsonb_build_object(
      'lists', public.zamil_space(p_uid, '{"do":"lists"}'::jsonb),
      'decks', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'cards', (select count(*) from public.zamil_cards c where c.deck_id = d.id),
          'due', (select count(*) from public.zamil_cards c where c.deck_id = d.id and c.due <= v_today)) order by d.created_at desc) from public.zamil_decks d where d.uid = p_uid), '[]'::jsonb),
      'pages', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'title', g.title, 'views', g.views, 'hidden', g.hidden, 'at', g.updated_at) order by g.updated_at desc) from public.zamil_pages g where g.uid = p_uid), '[]'::jsonb));

  elsif v_do = 'rec_add' then
    perform pg_advisory_xact_lock(hashtext('zamil_rec:' || p_uid));
    select count(*) into v_n from public.zamil_records r where r.uid = p_uid;
    if v_n + jsonb_array_length(a -> 'rows') > (a ->> 'max')::integer then return jsonb_build_object('ok', false, 'error', 'limit', 'max', (a ->> 'max')::integer); end if;
    with new as (insert into public.zamil_records (uid, list, at, data)
      select p_uid, left(a ->> 'list', 60), (x ->> 'at')::date, x -> 'data' from jsonb_array_elements(a -> 'rows') x returning id)
    select jsonb_agg(id) into v_ids from new;
    return jsonb_build_object('ok', true, 'ids', v_ids);

  elsif v_do = 'rec_rows' then
    return coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'at', t.at, 'data', t.data) order by t.at desc, t.id desc) from (
      select r.id, r.at, r.data from public.zamil_records r where r.uid = p_uid and r.list = a ->> 'list'
        and r.at >= coalesce((a ->> 'from')::date, '-infinity') and r.at <= coalesce((a ->> 'to')::date, 'infinity')
      order by r.at desc, r.id desc limit least(coalesce((a ->> 'limit')::integer, 5000), 10000)) t), '[]'::jsonb);

  elsif v_do = 'rec_update' then
    update public.zamil_records r set data = jsonb_strip_nulls(r.data || coalesce(a -> 'data', '{}'::jsonb)), at = coalesce((a ->> 'at')::date, r.at) where r.uid = p_uid and r.id = v_id::bigint;
    return jsonb_build_object('ok', found);

  elsif v_do = 'rec_delete' then
    delete from public.zamil_records r where r.uid = p_uid and r.id in (select (x)::bigint from jsonb_array_elements_text(a -> 'ids') x);
    get diagnostics v_n = row_count;
    return jsonb_build_object('ok', true, 'n', v_n);

  elsif v_do = 'rec_drop' then
    delete from public.zamil_records r where r.uid = p_uid and r.list = a ->> 'list';
    return jsonb_build_object('ok', true);

  elsif v_do = 'deck_put' then
    perform pg_advisory_xact_lock(hashtext('zamil_deck:' || p_uid));
    select count(*) into v_n from public.zamil_cards c where c.uid = p_uid;
    if v_n + jsonb_array_length(a -> 'cards') > (a ->> 'max')::integer then return jsonb_build_object('ok', false, 'error', 'limit', 'max', (a ->> 'max')::integer); end if;
    insert into public.zamil_decks as d (id, uid, name) values (v_id, p_uid, left(a ->> 'name', 80)) on conflict (uid, name) do update set name = excluded.name returning d.id into v_id;
    insert into public.zamil_cards (deck_id, uid, q, answer) select v_id, p_uid, left(x ->> 'q', 500), left(x ->> 'a', 1000) from jsonb_array_elements(a -> 'cards') x;
    return jsonb_build_object('ok', true, 'id', v_id, 'cards', (select count(*) from public.zamil_cards c where c.deck_id = v_id));

  elsif v_do = 'cards' then
    return coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'q', t.q, 'a', t.answer, 'due', t.due, 'seen', t.seen, 'lapses', t.lapses, 'deck', t.name) order by t.due, t.id) from (
      select c.*, d.name from public.zamil_cards c join public.zamil_decks d on d.id = c.deck_id where c.uid = p_uid and (v_id is null or c.deck_id = v_id)
        and (coalesce((a ->> 'all')::boolean, false) or c.due <= v_today) order by c.due, c.id limit least(coalesce((a ->> 'limit')::integer, 40), 500)) t), '[]'::jsonb);

  elsif v_do = 'review' then
    -- grade 0: forgot, 1: hard, 2: knew it
    update public.zamil_cards c set
      seen = c.seen + 1,
      lapses = c.lapses + case when g.v = 0 then 1 else 0 end,
      ease = greatest(1.3, least(3.0, c.ease + case g.v when 0 then -0.2 when 1 then -0.1 else 0.05 end)),
      gap = g.next,
      due = v_today + g.next
    from (select (a ->> 'grade')::integer v, case (a ->> 'grade')::integer when 0 then 0 when 1 then greatest(1, round(x.gap * 1.2)::integer) else case when x.gap < 1 then 1 when x.gap = 1 then 3 else least(365, round(x.gap * x.ease)::integer) end end next
      from public.zamil_cards x where x.id = v_id::bigint and x.uid = p_uid) g
    where c.id = v_id::bigint and c.uid = p_uid;
    return jsonb_build_object('ok', found, 'gap', (select c.gap from public.zamil_cards c where c.id = v_id::bigint and c.uid = p_uid));

  elsif v_do = 'card_delete' then
    delete from public.zamil_cards c where c.uid = p_uid and c.id = v_id::bigint;
    return jsonb_build_object('ok', found);

  elsif v_do = 'deck_delete' then
    delete from public.zamil_decks d where d.uid = p_uid and d.id = v_id;
    return jsonb_build_object('ok', found);

  elsif v_do = 'page_put' then
    perform pg_advisory_xact_lock(hashtext('zamil_page:' || p_uid));
    select count(*) into v_n from public.zamil_pages g where g.uid = p_uid and g.id <> v_id;
    if v_n >= (a ->> 'max')::integer then return jsonb_build_object('ok', false, 'error', 'limit', 'max', (a ->> 'max')::integer); end if;
    insert into public.zamil_pages as g (id, uid, title, html) values (v_id, p_uid, left(a ->> 'title', 120), a ->> 'html')
      on conflict (id) do update set title = excluded.title, html = excluded.html, updated_at = now() where g.uid = p_uid;
    return jsonb_build_object('ok', found);

  elsif v_do = 'page_delete' then
    delete from public.zamil_pages g where g.uid = p_uid and g.id = v_id;
    return jsonb_build_object('ok', found);

  -- Public: anyone with the link.
  elsif v_do = 'page_view' then
    update public.zamil_pages g set views = g.views + 1 where g.id = v_id and not g.hidden;
    return (select jsonb_build_object('title', g.title, 'html', g.html) from public.zamil_pages g where g.id = v_id and not g.hidden);

  elsif v_do = 'page_report' then
    insert into public.zamil_page_reports (page_id, who, reason) select g.id, left(a ->> 'who', 64), left(coalesce(a ->> 'reason', ''), 300) from public.zamil_pages g where g.id = v_id on conflict do nothing;
    if found then update public.zamil_pages g set reports = g.reports + 1, hidden = g.hidden or g.reports + 1 >= 3 where g.id = v_id; end if;
    return jsonb_build_object('ok', true);

  -- Owner of the site: pages people reported.
  elsif v_do = 'reported' then
    return coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'title', g.title, 'reports', g.reports, 'hidden', g.hidden, 'views', g.views,
      'reasons', (select coalesce(jsonb_agg(r.reason), '[]'::jsonb) from public.zamil_page_reports r where r.page_id = g.id and r.reason <> '')) order by g.reports desc) from public.zamil_pages g where g.reports > 0 or g.hidden), '[]'::jsonb);
  elsif v_do = 'page_hide' then
    update public.zamil_pages g set hidden = (a ->> 'hidden')::boolean, reports = case when (a ->> 'hidden')::boolean then g.reports else 0 end where g.id = v_id;
    if not (a ->> 'hidden')::boolean then delete from public.zamil_page_reports r where r.page_id = v_id; end if;
    return jsonb_build_object('ok', true);
  end if;
  raise exception 'unknown space action %', v_do;
end $$;
revoke all on function public.zamil_space(text, jsonb) from public, anon, authenticated;

do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.zamil_agent_call(text,text,jsonb)'::regprocedure);
  if position('zamil_space' in d) > 0 then return; end if;
  n := replace(d, $r$  elsif p_action = 'track' then$r$, $r$  elsif p_action = 'space' then
    return public.zamil_space(v_uid, a);

  elsif p_action = 'track' then$r$);
  if n = d then raise exception 'space: track not found'; end if;
  d := n;
  n := replace(d, $r$      'assistant', (select to_jsonb(x) - 'uid' from public.zamil_assistants x where x.id = a ->> 'assistant' and x.uid = v_uid),$r$,
    $r$      'assistant', (select to_jsonb(x) - 'uid' from public.zamil_assistants x where x.id = a ->> 'assistant' and x.uid = v_uid),
      'lists', public.zamil_space(v_uid, '{"do":"lists"}'::jsonb),$r$);
  if n = d then raise exception 'space: kit not found'; end if;
  execute n;
end $do$;
revoke all on function public.zamil_agent_call(text, text, jsonb) from public;
grant execute on function public.zamil_agent_call(text, text, jsonb) to anon, authenticated;
