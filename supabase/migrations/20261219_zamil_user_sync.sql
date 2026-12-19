-- Per-user chat sync (one row per chat) and per-user settings (memories, projects). RLS: owner only.
create table if not exists public.zamil_chats (
  user_id uuid not null references auth.users (id) on delete cascade,
  chat_id text not null check (char_length(chat_id) between 1 and 80),
  data jsonb not null,
  bytes integer not null default 0 check (bytes <= 2000000),
  updated_at bigint not null,
  primary key (user_id, chat_id)
);
create index if not exists zamil_chats_user_updated_idx on public.zamil_chats (user_id, updated_at desc);
create table if not exists public.zamil_user_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  memories jsonb not null default '[]'::jsonb,
  projects jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.zamil_chats enable row level security;
alter table public.zamil_user_state enable row level security;
-- Real (non-anonymous) signed-in users, own rows only.
create policy "own chats" on public.zamil_chats as permissive for all to authenticated
  using ((select auth.uid()) = user_id and not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false))
  with check ((select auth.uid()) = user_id and not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false));
create policy "own state" on public.zamil_user_state as permissive for all to authenticated
  using ((select auth.uid()) = user_id and not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false))
  with check ((select auth.uid()) = user_id and not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false));
revoke all on table public.zamil_chats, public.zamil_user_state from anon;
grant select, insert, update, delete on table public.zamil_chats to authenticated;
grant select, insert, update on table public.zamil_user_state to authenticated;
