-- Paid plans (Polar). Written only by the zamil-media function (service role) from verified webhooks.
create table if not exists public.zamil_subscriptions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  status text not null,
  subscription_id text,
  product_id text,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.zamil_subscriptions enable row level security;
revoke all on table public.zamil_subscriptions from anon, authenticated;
grant select, insert, update, delete on table public.zamil_subscriptions to service_role;
create policy "own plan: read" on public.zamil_subscriptions for select to authenticated
  using ((select auth.uid()) = user_id);
grant select on table public.zamil_subscriptions to authenticated;
