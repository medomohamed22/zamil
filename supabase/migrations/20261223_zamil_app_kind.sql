-- Daily allowance for connected-app actions (Composio: Gmail, Calendar, …).
alter table public.zamil_usage drop constraint if exists zamil_usage_kind_check;
alter table public.zamil_usage add constraint zamil_usage_kind_check check (kind in ('message', 'image', 'video', 'code', 'smart', 'app'));
