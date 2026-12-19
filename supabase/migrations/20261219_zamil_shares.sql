-- Shared conversations (read-only links), kept 30 days.
create table if not exists public.shares (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{10,40}$'),
  title text not null default '',
  payload jsonb not null,
  bytes integer not null check (bytes > 0 and bytes <= 300000),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days')
);
create index if not exists shares_expires_at_idx on public.shares (expires_at);
alter table public.shares enable row level security;
revoke all on table public.shares from anon, authenticated;
grant select, insert, delete on table public.shares to service_role;
