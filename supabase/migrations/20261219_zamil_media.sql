-- Zamil: AI-generated media kept for 30 days (applied to project "Zamil").
-- Files live in Storage (bucket zamil-media); this table holds metadata only.
create table if not exists public.media (
  id text primary key,
  kind text not null check (kind in ('image', 'video')),
  path text not null unique,
  mime text not null,
  bytes integer not null check (bytes > 0),
  original_bytes integer,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days')
);
create index if not exists media_expires_at_idx on public.media (expires_at);
create index if not exists media_created_at_idx on public.media (created_at);
alter table public.media enable row level security;
revoke all on table public.media from anon, authenticated;
grant select, insert, update, delete on table public.media to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('zamil-media', 'zamil-media', false, 10485760, array['image/webp', 'image/png', 'image/jpeg', 'video/mp4'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- The shared secret lives in Vault (created once, never committed):
--   select vault.create_secret('<64 hex chars>', 'zamil_media_secret');
create or replace function public.zamil_media_secret_ok(candidate text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'zamil_media_secret' and decrypted_secret = candidate);
$$;
revoke all on function public.zamil_media_secret_ok(text) from public, anon, authenticated;
grant execute on function public.zamil_media_secret_ok(text) to service_role;

-- Daily cleanup (03:17 UTC) of expired files through the Edge Function.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
select cron.schedule('zamil-media-cleanup', '17 3 * * *', $$
  select net.http_post(
    url := 'https://xncapmzlwuisupkjlftb.supabase.co/functions/v1/zamil-media?action=cleanup',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-zamil-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'zamil_media_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
$$);
