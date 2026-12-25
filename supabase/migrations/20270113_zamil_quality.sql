-- Learning from real mistakes. A person who dislikes a reply can say why and, only if they choose to,
-- attach the message and the reply (cleaned of numbers, mails and links first). Failed replies are
-- noted without any content. The owner turns the useful ones into permanent test cases.
create table if not exists public.zamil_quality (
  id text primary key,
  uid text not null,
  kind text not null check (kind in ('dislike', 'fail')),
  reason text not null default '',
  comment text,
  question text,
  answer text,
  tools text[] not null default '{}',
  client text not null default 'web',
  status text not null default 'new' check (status in ('new', 'case', 'done')),
  created_at timestamptz not null default now()
);
create index if not exists zamil_quality_new on public.zamil_quality (kind, status, created_at desc);
create index if not exists zamil_quality_uid on public.zamil_quality (uid, created_at);

create table if not exists public.zamil_eval_cases (
  id text primary key,
  task jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.zamil_quality enable row level security;
alter table public.zamil_eval_cases enable row level security;
revoke all on public.zamil_quality, public.zamil_eval_cases from anon, authenticated;

create or replace function public.zamil_quality_call(p_action text, a jsonb)
returns jsonb language plpgsql set search_path = '' as $f$
begin
  if p_action = 'quality_add' then
    if (select count(*) from public.zamil_quality q where q.uid = a ->> 'uid' and q.created_at > now() - interval '1 day') >= 40 then
      return jsonb_build_object('ok', false);
    end if;
    insert into public.zamil_quality (id, uid, kind, reason, comment, question, answer, tools, client)
      values (a ->> 'id', a ->> 'uid', a ->> 'kind', left(coalesce(a ->> 'reason', ''), 60), left(a ->> 'comment', 600), left(a ->> 'question', 2000), left(a ->> 'answer', 4000),
        array(select left(x, 40) from jsonb_array_elements_text(coalesce(a -> 'tools', '[]'::jsonb)) x limit 12), left(coalesce(a ->> 'client', 'web'), 12))
      on conflict (id) do nothing;
    return jsonb_build_object('ok', true);

  elsif p_action = 'quality_list' then
    return jsonb_build_object(
      'dislikes', coalesce((select jsonb_agg(to_jsonb(x) - 'uid' order by x.created_at desc) from
        (select * from public.zamil_quality where kind = 'dislike' and status = 'new' order by created_at desc limit 40) x), '[]'::jsonb),
      'reasons', coalesce((select jsonb_object_agg(r.reason, r.n) from
        (select reason, count(*) n from public.zamil_quality where kind = 'dislike' and created_at > now() - interval '30 days' group by reason) r), '{}'::jsonb),
      'fails', coalesce((select jsonb_agg(jsonb_build_object('reason', f.reason, 'tools', f.tools, 'n', f.n, 'users', f.users, 'last', f.last) order by f.n desc, f.last desc) from
        (select reason, tools, count(*) n, count(distinct uid) users, max(created_at) last from public.zamil_quality
          where kind = 'fail' and status = 'new' and created_at > now() - interval '14 days' group by reason, tools order by 3 desc limit 30) f), '[]'::jsonb),
      'cases', public.zamil_quality_call('quality_cases', a));

  elsif p_action = 'quality_cases' then
    return coalesce((select jsonb_agg(c.task || jsonb_build_object('id', c.id) order by c.created_at) from public.zamil_eval_cases c), '[]'::jsonb);

  elsif p_action = 'quality_set' then
    if a ? 'fail' then
      update public.zamil_quality set status = 'done' where kind = 'fail' and status = 'new' and reason = a ->> 'fail'
        and tools = array(select x from jsonb_array_elements_text(coalesce(a -> 'tools', '[]'::jsonb)) x);
    else
      update public.zamil_quality set status = a ->> 'status' where id = a ->> 'id' and kind = 'dislike';
    end if;
    return jsonb_build_object('ok', found);

  elsif p_action = 'quality_case_put' then
    if (select count(*) from public.zamil_eval_cases) >= 60 then return jsonb_build_object('ok', false, 'error', 'limit'); end if;
    insert into public.zamil_eval_cases (id, task) values (a ->> 'id', a -> 'task') on conflict (id) do update set task = excluded.task;
    return jsonb_build_object('ok', true);

  elsif p_action = 'quality_case_delete' then
    delete from public.zamil_eval_cases where id = a ->> 'id';
    return jsonb_build_object('ok', found);
  end if;
  raise exception 'unknown action %', p_action;
end $f$;
revoke all on function public.zamil_quality_call(text, jsonb) from public, anon, authenticated;

do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.zamil_agent_call(text,text,jsonb)'::regprocedure);
  if position('zamil_quality_call' in d) > 0 then return; end if;
  n := replace(d, $r$  elsif p_action = 'cleanup' then
$r$, $r$  elsif left(p_action, 8) = 'quality_' then
    return public.zamil_quality_call(p_action, a);

  elsif p_action = 'cleanup' then
    delete from public.zamil_quality where created_at < now() - interval '90 days';
$r$);
  if n = d then raise exception 'quality: cleanup not found'; end if;
  execute n;
end $do$;
revoke all on function public.zamil_agent_call(text, text, jsonb) from public;
grant execute on function public.zamil_agent_call(text, text, jsonb) to anon, authenticated;
